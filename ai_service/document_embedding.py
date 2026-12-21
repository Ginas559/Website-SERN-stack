from __future__ import annotations

from typing import Any

import httpx2
import numpy as np
from google import genai
from google.genai import errors, types

from .config import GEMINI_TIMEOUT_MS, MODEL_NAME, VECTOR_DIMENSION, get_api_key
from .index_builder import (
    EmbeddingOutcomeUnknownError,
    EmbeddingProviderError,
    TransientEmbeddingProviderError,
)


class ApiKeyNotConfiguredError(EmbeddingProviderError):
    pass


class InvalidDocumentEmbeddingError(EmbeddingProviderError):
    pass


def _retry_after_seconds(error: errors.APIError) -> float | None:
    response = getattr(error, "response", None)
    headers = getattr(response, "headers", None)
    if headers is None:
        return None
    try:
        value = float(headers.get("retry-after"))
    except (TypeError, ValueError):
        return None
    return value if value >= 0 else None


class GeminiDocumentEmbedder:
    def __init__(self) -> None:
        api_key = get_api_key()
        if not api_key:
            raise ApiKeyNotConfiguredError("Gemini API key is not configured.")
        self._client_manager = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=GEMINI_TIMEOUT_MS),
        )
        self._client: Any | None = None

    def __enter__(self) -> GeminiDocumentEmbedder:
        self._client = self._client_manager.__enter__()
        return self

    def __exit__(self, exc_type: Any, exc_value: Any, traceback: Any) -> Any:
        self._client = None
        return self._client_manager.__exit__(exc_type, exc_value, traceback)

    def __call__(self, document: str) -> np.ndarray:
        if self._client is None:
            raise RuntimeError("GeminiDocumentEmbedder must be used as a context manager.")
        try:
            response = self._client.models.embed_content(
                model=MODEL_NAME,
                contents=document,
                config=types.EmbedContentConfig(
                    output_dimensionality=VECTOR_DIMENSION,
                ),
            )
        except errors.APIError as error:
            status = getattr(error, "code", None)
            if status == 429 or status in {500, 502, 503, 504}:
                raise TransientEmbeddingProviderError(
                    f"Gemini returned HTTP {status}.",
                    retry_after=_retry_after_seconds(error),
                ) from None
            raise EmbeddingProviderError(
                f"Gemini rejected the embedding request (HTTP {status})."
            ) from None
        except (httpx2.HTTPError, TimeoutError, OSError):
            raise EmbeddingOutcomeUnknownError(
                "Gemini request outcome is unknown; automatic retry is unsafe."
            ) from None

        embeddings = getattr(response, "embeddings", None)
        if not embeddings or len(embeddings) != 1:
            raise InvalidDocumentEmbeddingError(
                "Gemini did not return exactly one document embedding."
            )
        values = getattr(embeddings[0], "values", None)
        if values is None:
            raise InvalidDocumentEmbeddingError("Gemini returned an empty document embedding.")
        try:
            vector = np.asarray(values, dtype=np.float32)
        except (TypeError, ValueError, OverflowError):
            raise InvalidDocumentEmbeddingError(
                "Gemini returned non-numeric embedding values."
            ) from None
        if vector.shape != (VECTOR_DIMENSION,) or not np.isfinite(vector).all():
            raise InvalidDocumentEmbeddingError(
                f"Gemini embedding must contain {VECTOR_DIMENSION} finite values."
            )
        return vector
