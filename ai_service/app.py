import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Callable

import numpy as np
from fastapi import FastAPI, HTTPException

from .config import AI_DATA_DIR, MODEL_NAME, VECTOR_DIMENSION
from .embedding import (
    ApiKeyNotConfiguredError,
    EmbeddingRequestError,
    InvalidEmbeddingError,
    embed_query,
)
from .faiss_index import BookFaissIndex, IndexLoadError
from .schemas import HealthResponse, SearchRequest, SearchResponse


logger = logging.getLogger(__name__)
Embedder = Callable[[str], np.ndarray]


def create_app(
    index_dir: Path = AI_DATA_DIR,
    embedder: Embedder = embed_query,
) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI):
        try:
            application.state.book_index = BookFaissIndex.load(index_dir)
        except IndexLoadError as error:
            application.state.book_index = None
            logger.warning("FAISS index unavailable (%s)", type(error).__name__)
        yield

    application = FastAPI(title="Book Search AI Service", lifespan=lifespan)

    @application.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        book_index = application.state.book_index
        loaded = book_index is not None
        return HealthResponse(
            status="ok" if loaded else "degraded",
            indexLoaded=loaded,
            model=MODEL_NAME,
            dimension=VECTOR_DIMENSION,
            indexedBooks=book_index.indexed_books if loaded else 0,
        )

    @application.post("/search", response_model=SearchResponse)
    def search(request: SearchRequest) -> SearchResponse:
        book_index = application.state.book_index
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

    return application


app = create_app()
