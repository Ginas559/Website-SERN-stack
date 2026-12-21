import httpx2
import numpy as np
from google import genai
from google.genai import errors, types

from .config import GEMINI_TIMEOUT_MS, MODEL_NAME, VECTOR_DIMENSION, get_api_key


class ApiKeyNotConfiguredError(Exception):
    pass


class EmbeddingRequestError(Exception):
    pass


class InvalidEmbeddingError(Exception):
    pass


def embed_query(query: str) -> np.ndarray:
    api_key = get_api_key()
    if not api_key:
        raise ApiKeyNotConfiguredError

    formatted_query = f"task: search result | query: {query}"
    try:
        with genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=GEMINI_TIMEOUT_MS),
        ) as client:
            response = client.models.embed_content(
                model=MODEL_NAME,
                contents=formatted_query,
                config=types.EmbedContentConfig(
                    output_dimensionality=VECTOR_DIMENSION
                ),
            )
    except (errors.APIError, httpx2.HTTPError, TimeoutError, OSError):
        raise EmbeddingRequestError from None

    if not response.embeddings or not response.embeddings[0].values:
        raise InvalidEmbeddingError

    try:
        vector = np.asarray(response.embeddings[0].values, dtype=np.float32)
    except (TypeError, ValueError, OverflowError):
        raise InvalidEmbeddingError from None

    if vector.shape != (VECTOR_DIMENSION,) or not np.isfinite(vector).all():
        raise InvalidEmbeddingError

    norm = float(np.linalg.norm(vector))
    if not np.isfinite(norm) or norm == 0:
        raise InvalidEmbeddingError

    return np.ascontiguousarray(vector / norm, dtype=np.float32)
