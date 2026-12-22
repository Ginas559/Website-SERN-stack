import hmac
import logging
from contextlib import AbstractContextManager, asynccontextmanager, nullcontext
from pathlib import Path
from typing import Callable

import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException

from .config import AI_DATA_DIR, MODEL_NAME, VECTOR_DIMENSION, get_internal_token
from .document_embedding import ApiKeyNotConfiguredError as DocumentApiKeyNotConfiguredError
from .document_embedding import GeminiDocumentEmbedder
from .embedding import (
    ApiKeyNotConfiguredError,
    EmbeddingRequestError,
    InvalidEmbeddingError,
    embed_query,
)
from .faiss_index import BookFaissIndex, IndexLoadError
from .index_builder import (
    EmbeddingOutcomeUnknownError,
    EmbeddingProviderError,
    InvalidBookDataError,
    TransientEmbeddingProviderError,
)
from .index_store import (
    IndexStoreError,
    IndexStoreLoadError,
    IndexedBookStore,
)
from .schemas import (
    HealthResponse,
    IndexMutationResponse,
    IndexStateResponse,
    IndexSyncRequest,
    IndexSyncResponse,
    IndexUpsertRequest,
    SearchRequest,
    SearchResponse,
)


logger = logging.getLogger(__name__)
Embedder = Callable[[str], np.ndarray]
BatchEmbedder = Callable[[], AbstractContextManager[Embedder]]


def embed_document(document: str) -> np.ndarray:
    with GeminiDocumentEmbedder() as embedder:
        return embedder(document)


def create_app(
    index_dir: Path = AI_DATA_DIR,
    embedder: Embedder = embed_query,
    document_embedder: Embedder = embed_document,
    sync_embedder: BatchEmbedder | None = None,
    internal_token: str | None = None,
) -> FastAPI:
    token = get_internal_token() if internal_token is None else internal_token
    # One Gemini client per sync batch instead of one per book. Injected test
    # embedders stay plain callables wrapped in a no-op context.
    if sync_embedder is None:
        sync_embedder = (
            GeminiDocumentEmbedder
            if document_embedder is embed_document
            else lambda: nullcontext(document_embedder)
        )

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        application.state.store = None
        application.state.book_index = None
        try:
            application.state.store = IndexedBookStore.load(index_dir)
        except IndexStoreLoadError as error:
            logger.warning("Writable index unavailable (%s)", str(error)[:120])

        if application.state.store is None:
            try:
                application.state.book_index = BookFaissIndex.load(index_dir)
            except IndexLoadError as error:
                logger.warning("FAISS index unavailable (%s)", type(error).__name__)
        yield

    application = FastAPI(title="Book Search AI Service", lifespan=lifespan)

    def require_token(authorization: str | None = Header(default=None)) -> None:
        if not token:
            raise HTTPException(
                status_code=503,
                detail="Index writes are disabled: AI_INTERNAL_TOKEN is not configured.",
            )
        expected = f"Bearer {token}"
        if not authorization or not hmac.compare_digest(authorization, expected):
            raise HTTPException(status_code=401, detail="Invalid index write token.")

    def searchable():
        return application.state.store or application.state.book_index

    def state_response(store: IndexedBookStore) -> IndexStateResponse:
        state = store.state()
        return IndexStateResponse(
            model=MODEL_NAME,
            dimension=VECTOR_DIMENSION,
            writable=True,
            fingerprints=store.fingerprints(),
            buildId=state["buildId"],
            revision=state["revision"],
            indexedBooks=state["indexedBooks"],
            updatedAt=state["updatedAt"],
        )

    def translate_embedding_error(error: Exception) -> HTTPException:
        if isinstance(error, DocumentApiKeyNotConfiguredError):
            return HTTPException(status_code=503, detail="Gemini API key is not configured.")
        if isinstance(error, TransientEmbeddingProviderError):
            return HTTPException(status_code=503, detail="Gemini is rate limiting embeddings.")
        if isinstance(error, EmbeddingOutcomeUnknownError):
            return HTTPException(
                status_code=502,
                detail="Gemini embedding outcome is unknown; reconcile the index.",
            )
        if isinstance(error, ApiKeyNotConfiguredError):
            return HTTPException(status_code=503, detail="Gemini API key is not configured.")
        if isinstance(error, (InvalidBookDataError, InvalidEmbeddingError)):
            return HTTPException(status_code=422, detail=str(error))
        if isinstance(error, EmbeddingProviderError):
            return HTTPException(status_code=502, detail="Gemini embedding request failed.")
        return HTTPException(status_code=500, detail="Index update failed.")

    @application.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        active = searchable()
        loaded = active is not None
        return HealthResponse(
            status="ok" if loaded else "degraded",
            indexLoaded=loaded,
            model=MODEL_NAME,
            dimension=VECTOR_DIMENSION,
            indexedBooks=active.indexed_books if loaded else 0,
        )

    @application.post("/search", response_model=SearchResponse)
    def search(request: SearchRequest) -> SearchResponse:
        book_index = searchable()
        if book_index is None:
            raise HTTPException(status_code=503, detail="FAISS index is unavailable.")

        try:
            vector = embedder(request.query)
        except ApiKeyNotConfiguredError:
            raise HTTPException(
                status_code=503,
                detail="Gemini API key is not configured.",
            ) from None
        except EmbeddingRequestError as error:
            logger.warning("Gemini embedding request failed (%s)", type(error).__name__)
            raise HTTPException(
                status_code=502,
                detail="Gemini embedding request failed.",
            ) from None
        except InvalidEmbeddingError:
            logger.error("Gemini returned an invalid embedding.")
            raise HTTPException(
                status_code=502,
                detail="Gemini returned an invalid embedding.",
            ) from None

        try:
            results = book_index.search(vector, request.topK)
        except ValueError:
            logger.error("FAISS rejected the query embedding.")
            raise HTTPException(
                status_code=502,
                detail="Query embedding is incompatible with the FAISS index.",
            ) from None

        return SearchResponse(
            model=MODEL_NAME,
            dimension=VECTOR_DIMENSION,
            results=results,
        )

    @application.get("/index/state", response_model=IndexStateResponse, dependencies=[Depends(require_token)])
    def index_state() -> IndexStateResponse:
        store = application.state.store
        if store is None:
            raise HTTPException(status_code=503, detail="Writable index is unavailable.")
        return state_response(store)

    @application.post(
        "/index/books",
        response_model=IndexMutationResponse,
        dependencies=[Depends(require_token)],
    )
    def index_book(request: IndexUpsertRequest) -> IndexMutationResponse:
        store = application.state.store
        if store is None:
            raise HTTPException(status_code=503, detail="Writable index is unavailable.")

        try:
            status = store.upsert(request.book, document_embedder)
        except HTTPException:
            raise
        except (InvalidBookDataError, InvalidEmbeddingError) as error:
            raise HTTPException(status_code=422, detail=str(error)) from None
        except (
            ApiKeyNotConfiguredError,
            EmbeddingOutcomeUnknownError,
            EmbeddingProviderError,
            TransientEmbeddingProviderError,
        ) as error:
            raise translate_embedding_error(error) from None
        except IndexStoreError as error:
            logger.error("Index persist failed (%s)", str(error)[:200])
            raise HTTPException(status_code=500, detail=str(error)) from None

        state = store.state()
        return IndexMutationResponse(
            status=status,
            indexedBooks=store.indexed_books,
            buildId=state["buildId"],
            revision=state["revision"],
        )

    @application.delete(
        "/index/books/{book_id}",
        response_model=IndexMutationResponse,
        dependencies=[Depends(require_token)],
    )
    def remove_indexed_book(book_id: int) -> IndexMutationResponse:
        store = application.state.store
        if store is None:
            raise HTTPException(status_code=503, detail="Writable index is unavailable.")
        if book_id <= 0:
            raise HTTPException(status_code=422, detail="Book ID must be a positive integer.")

        try:
            removed = store.remove(book_id)
        except IndexStoreError as error:
            raise HTTPException(status_code=409, detail=str(error)) from None

        if not removed:
            raise HTTPException(status_code=404, detail="Book is not in the index.")

        state = store.state()
        return IndexMutationResponse(
            status="removed",
            indexedBooks=store.indexed_books,
            buildId=state["buildId"],
            revision=state["revision"],
        )

    @application.post(
        "/index/sync",
        response_model=IndexSyncResponse,
        dependencies=[Depends(require_token)],
    )
    def sync_index(request: IndexSyncRequest) -> IndexSyncResponse:
        store = application.state.store
        if store is None:
            raise HTTPException(status_code=503, detail="Writable index is unavailable.")

        try:
            with sync_embedder() as batch_embedder:
                report = store.sync(request.books, batch_embedder, request.prune)
        except HTTPException:
            raise
        except (
            ApiKeyNotConfiguredError,
            EmbeddingOutcomeUnknownError,
            EmbeddingProviderError,
            TransientEmbeddingProviderError,
        ) as error:
            raise translate_embedding_error(error) from None
        except IndexStoreError as error:
            logger.error("Index sync persist failed (%s)", str(error)[:200])
            raise HTTPException(status_code=500, detail=str(error)) from None

        state = store.state()
        return IndexSyncResponse(
            **report,
            buildId=state["buildId"],
            revision=state["revision"],
        )

    @application.post("/index/reload", response_model=IndexStateResponse, dependencies=[Depends(require_token)])
    def reload_index() -> IndexStateResponse:
        try:
            store = IndexedBookStore.load(index_dir)
        except IndexStoreLoadError as error:
            raise HTTPException(status_code=503, detail=str(error)) from None

        application.state.store = store
        application.state.book_index = None
        return state_response(store)

    return application


app = create_app()
