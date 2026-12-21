from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from google.genai import errors

from ai_service.config import GEMINI_TIMEOUT_MS, MODEL_NAME, VECTOR_DIMENSION
from ai_service.document_embedding import ApiKeyNotConfiguredError, GeminiDocumentEmbedder
from ai_service.index_builder import (
    EmbeddingOutcomeUnknownError,
    TransientEmbeddingProviderError,
)


class FakeClient:
    def __init__(self, response: object | None = None, error: Exception | None = None) -> None:
        self.response = response
        self.error = error
        self.models = SimpleNamespace(embed_content=self.embed_content)
        self.call_args: dict[str, object] | None = None

    def __enter__(self) -> FakeClient:
        return self

    def __exit__(self, exc_type: object, exc_value: object, traceback: object) -> None:
        del exc_type, exc_value, traceback
        return None

    def embed_content(self, **kwargs: object) -> object:
        self.call_args = kwargs
        if self.error is not None:
            raise self.error
        return self.response


class GeminiDocumentEmbedderTests(unittest.TestCase):
    @patch("ai_service.document_embedding.get_api_key", return_value="test-key-not-used")
    @patch("ai_service.document_embedding.genai.Client")
    def test_sends_one_document_with_embedding_2_dimension_and_timeout(
        self,
        client_factory: Mock,
        mock_api_key: Mock,
    ) -> None:
        del mock_api_key
        fake_client = FakeClient(
            response=SimpleNamespace(
                embeddings=[SimpleNamespace(values=[1.0] + [0.0] * (VECTOR_DIMENSION - 1))]
            )
        )
        client_factory.return_value = fake_client
        document = "title: Một cuốn sách | text: Nội dung tiếng Việt"

        with GeminiDocumentEmbedder() as embedder:
            vector = embedder(document)

        self.assertEqual(vector.shape, (VECTOR_DIMENSION,))
        self.assertEqual(fake_client.call_args["model"], MODEL_NAME)
        self.assertEqual(fake_client.call_args["contents"], document)
        self.assertEqual(
            fake_client.call_args["config"].output_dimensionality,
            VECTOR_DIMENSION,
        )
        client_factory.assert_called_once()
        self.assertEqual(
            client_factory.call_args.kwargs["http_options"].timeout,
            GEMINI_TIMEOUT_MS,
        )

    @patch("ai_service.document_embedding.get_api_key", return_value="test-key-not-used")
    @patch("ai_service.document_embedding.genai.Client")
    def test_timeout_marks_outcome_unknown_without_leaking_error(
        self,
        client_factory: Mock,
        mock_api_key: Mock,
    ) -> None:
        del mock_api_key
        fake_client = FakeClient(error=TimeoutError("private response details"))
        client_factory.return_value = fake_client

        with GeminiDocumentEmbedder() as embedder:
            with self.assertRaisesRegex(EmbeddingOutcomeUnknownError, "outcome is unknown") as raised:
                embedder("title: Title | text: Text")

        self.assertNotIn("private response details", str(raised.exception))

    @patch("ai_service.document_embedding.get_api_key", return_value="test-key-not-used")
    @patch("ai_service.document_embedding.genai.Client")
    def test_rate_limit_is_classified_as_retryable_without_response_details(
        self,
        client_factory: Mock,
        mock_api_key: Mock,
    ) -> None:
        del mock_api_key
        api_error = errors.APIError(
            429,
            {"error": {"message": "private response details"}},
            response=SimpleNamespace(headers={"retry-after": "2"}),
        )
        client_factory.return_value = FakeClient(error=api_error)

        with GeminiDocumentEmbedder() as embedder:
            with self.assertRaises(TransientEmbeddingProviderError) as raised:
                embedder("title: Title | text: Text")

        self.assertEqual(raised.exception.retry_after, 2.0)
        self.assertNotIn("private response details", str(raised.exception))

    @patch("ai_service.document_embedding.get_api_key", return_value=None)
    def test_missing_api_key_is_reported_without_reading_or_printing_secret(
        self,
        mock_api_key: Mock,
    ) -> None:
        del mock_api_key
        with self.assertRaisesRegex(ApiKeyNotConfiguredError, "not configured"):
            GeminiDocumentEmbedder()

