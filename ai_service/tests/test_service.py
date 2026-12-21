import json
import logging
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Callable
from unittest.mock import MagicMock, patch

import faiss
import numpy as np
from fastapi.testclient import TestClient

from ai_service.app import create_app
from ai_service.config import GEMINI_TIMEOUT_MS, MODEL_NAME, VECTOR_DIMENSION
from ai_service.embedding import (
    ApiKeyNotConfiguredError,
    EmbeddingRequestError,
    embed_query,
)


def create_test_index(data_dir: Path, index_dimension: int = VECTOR_DIMENSION) -> None:
    vectors = np.zeros((2, index_dimension), dtype=np.float32)
    vectors[0, 0] = 1.0
    vectors[1, 1] = 1.0

    index = faiss.IndexIDMap2(faiss.IndexFlatIP(index_dimension))
    index.add_with_ids(vectors, np.array([101, 202], dtype=np.int64))
    faiss.write_index(index, str(data_dir / "books.index"))

    manifest = {
        "model": MODEL_NAME,
        "dimension": VECTOR_DIMENSION,
        "metric": "inner_product",
        "normalization": "l2",
        "index_type": "IndexIDMap2(IndexFlatIP)",
        "vector_count": 2,
        "index_file": "books.index",
    }
    (data_dir / "manifest.json").write_text(
        json.dumps(manifest),
        encoding="utf-8",
    )


class AiServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.data_dir = Path(self.temp_dir.name)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def client(
        self,
        embedder: Callable[[str], np.ndarray] | None = None,
    ) -> TestClient:
        return TestClient(
            create_app(
                index_dir=self.data_dir,
                embedder=embedder
                or (lambda query: np.eye(1, VECTOR_DIMENSION, dtype=np.float32)[0]),
            )
        )

    def test_health_reports_loaded_index_without_calling_gemini(self) -> None:
        create_test_index(self.data_dir)

        def unexpected_embedder(query: str) -> np.ndarray:
            raise AssertionError("health check must not call Gemini")

        with self.client(unexpected_embedder) as client:
            response = client.get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "status": "ok",
                "indexLoaded": True,
                "model": MODEL_NAME,
                "dimension": VECTOR_DIMENSION,
                "indexedBooks": 2,
            },
        )

    def test_health_is_degraded_when_index_is_missing(self) -> None:
        with self.client() as client:
            response = client.get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["indexLoaded"])
        self.assertEqual(response.json()["status"], "degraded")
        self.assertEqual(response.json()["indexedBooks"], 0)

    def test_search_returns_mapped_ids_scores_and_normalizes_query(self) -> None:
        create_test_index(self.data_dir)
        received_queries: list[str] = []

        def embedder(query: str) -> np.ndarray:
            received_queries.append(query)
            return np.array([4.0] + [0.0] * (VECTOR_DIMENSION - 1), dtype=np.float32)

        with self.client(embedder) as client:
            response = client.post("/search", json={"query": "backend books"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(received_queries, ["backend books"])
        self.assertEqual(response.json()["model"], MODEL_NAME)
        self.assertEqual(response.json()["dimension"], VECTOR_DIMENSION)
        self.assertEqual(
            [result["bookId"] for result in response.json()["results"]],
            [101, 202],
        )
        self.assertAlmostEqual(response.json()["results"][0]["score"], 1.0)

    def test_query_must_not_be_empty_or_whitespace(self) -> None:
        create_test_index(self.data_dir)
        with self.client() as client:
            for query in ("", "   "):
                response = client.post("/search", json={"query": query})
                self.assertEqual(response.status_code, 422)

    def test_top_k_is_limited_to_one_through_twenty(self) -> None:
        create_test_index(self.data_dir)
        with self.client() as client:
            for top_k in (0, 21):
                response = client.post(
                    "/search",
                    json={"query": "backend", "topK": top_k},
                )
                self.assertEqual(response.status_code, 422)

    def test_search_rejects_an_incompatible_index_dimension(self) -> None:
        create_test_index(self.data_dir, index_dimension=2)
        with self.client() as client:
            health = client.get("/health")
            response = client.post("/search", json={"query": "backend"})

        self.assertFalse(health.json()["indexLoaded"])
        self.assertEqual(response.status_code, 503)

    def test_gemini_failure_does_not_leak_exception_or_key_to_response_or_logs(self) -> None:
        create_test_index(self.data_dir)
        secret = "sentinel-api-key-must-not-leak"

        def failed_embedder(query: str) -> np.ndarray:
            raise EmbeddingRequestError(secret)

        with self.assertLogs("ai_service.app", level=logging.WARNING) as captured:
            with self.client(failed_embedder) as client:
                response = client.post("/search", json={"query": "backend"})

        self.assertEqual(response.status_code, 502)
        self.assertNotIn(secret, response.text)
        self.assertNotIn(secret, "\n".join(captured.output))

    def test_search_reports_missing_api_key_without_calling_provider(self) -> None:
        create_test_index(self.data_dir)

        def missing_key_embedder(query: str) -> np.ndarray:
            raise ApiKeyNotConfiguredError

        with self.client(missing_key_embedder) as client:
            response = client.post("/search", json={"query": "backend"})

        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            response.json()["detail"],
            "Gemini API key is not configured.",
        )

    def test_embedding_is_dimension_checked_and_normalized(self) -> None:
        values = [3.0] + [0.0] * (VECTOR_DIMENSION - 1)
        fake_client = MagicMock()
        fake_client.__enter__.return_value.models.embed_content.return_value = (
            SimpleNamespace(embeddings=[SimpleNamespace(values=values)])
        )

        with (
            patch("ai_service.embedding.get_api_key", return_value="test-key"),
            patch(
                "ai_service.embedding.genai.Client",
                return_value=fake_client,
            ) as client,
        ):
            vector = embed_query("sách backend")

        self.assertEqual(vector.shape, (VECTOR_DIMENSION,))
        self.assertTrue(np.isfinite(vector).all())
        self.assertAlmostEqual(float(np.linalg.norm(vector)), 1.0)
        self.assertEqual(client.call_args.kwargs["api_key"], "test-key")
        request = fake_client.__enter__.return_value.models.embed_content.call_args.kwargs
        self.assertEqual(request["model"], MODEL_NAME)
        self.assertEqual(
            request["contents"],
            "task: search result | query: sách backend",
        )
        self.assertEqual(
            request["config"].output_dimensionality,
            VECTOR_DIMENSION,
        )
        self.assertNotIn("http_options", request)
        self.assertEqual(
            client.call_args.kwargs["http_options"].timeout,
            GEMINI_TIMEOUT_MS,
        )
