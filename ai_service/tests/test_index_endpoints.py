import json
import shutil
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from ai_service.app import create_app
from ai_service.document_embedding import ApiKeyNotConfiguredError as DocumentApiKeyNotConfiguredError
from ai_service.index_builder import (
    InvalidEmbeddingError,
    TransientEmbeddingProviderError,
    build_staging_index,
)
from ai_service.tests.test_index_store import book_payload, stable_embedder


TOKEN = "internal-test-token"


class FailingBatchEmbedder:
    """Batch context whose every embedding attempt raises the given error."""

    def __init__(self, error: Exception) -> None:
        self.error = error
        self.calls: list[str] = []
        self.entered = 0
        self.exited = 0

    def __call__(self, document: str) -> None:
        self.calls.append(document)
        raise self.error

    def __enter__(self) -> "FailingBatchEmbedder":
        self.entered += 1
        return self

    def __exit__(self, exc_type, exc_value, traceback) -> bool:
        self.exited += 1
        return False


class IndexEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.data_dir = self.root / "ai-data"
        self.build_index(self.data_dir, [book_payload(1, "Dune"), book_payload(4, "Martian")])
        self.document_calls: list[str] = []

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def build_index(self, output_dir: Path, books: list[dict]) -> None:
        snapshot = self.root / f"snapshot-{output_dir.name}.json"
        snapshot.write_text(json.dumps({"books": books}), encoding="utf-8")
        if output_dir.exists():
            shutil.rmtree(output_dir)
        build_staging_index(snapshot, output_dir, stable_embedder)

    def client(
        self,
        token: str | None = TOKEN,
        document_embedder=None,
        sync_embedder=None,
    ) -> TestClient:
        if document_embedder is None:
            def document_embedder(document: str):
                self.document_calls.append(document)
                return stable_embedder(document)

        return TestClient(
            create_app(
                index_dir=self.data_dir,
                embedder=stable_embedder,
                document_embedder=document_embedder,
                sync_embedder=sync_embedder,
                internal_token=token,
            )
        )

    def test_writes_are_disabled_without_a_configured_token(self) -> None:
        with self.client(token="") as client:
            response = client.post("/index/books", json={"book": book_payload(9, "New")})

        self.assertEqual(response.status_code, 503)
        self.assertIn("disabled", response.json()["detail"])

    def test_writes_reject_a_missing_or_wrong_token(self) -> None:
        with self.client() as client:
            anonymous = client.post("/index/books", json={"book": book_payload(9, "New")})
            wrong = client.post(
                "/index/books",
                json={"book": book_payload(9, "New")},
                headers={"Authorization": "Bearer nope"},
            )

        self.assertEqual(anonymous.status_code, 401)
        self.assertEqual(wrong.status_code, 401)

    def test_upsert_makes_the_new_book_searchable_immediately(self) -> None:
        with self.client() as client:
            created = client.post(
                "/index/books",
                json={"book": book_payload(9, "Neuromancer")},
                headers={"Authorization": f"Bearer {TOKEN}"},
            )
            health = client.get("/health")
            found = client.post("/search", json={"query": "title: Neuromancer | text: Desc", "topK": 3})

        self.assertEqual(created.status_code, 200)
        self.assertEqual(created.json()["status"], "added")
        self.assertEqual(created.json()["indexedBooks"], 3)
        self.assertEqual(health.json()["indexedBooks"], 3)
        self.assertEqual(found.json()["results"][0]["bookId"], 9)
        self.assertEqual(len(self.document_calls), 1)

    def test_upsert_rejects_a_book_without_a_title(self) -> None:
        with self.client() as client:
            response = client.post(
                "/index/books",
                json={"book": {"id": 5, "title": "  "}},
                headers={"Authorization": f"Bearer {TOKEN}"},
            )

        self.assertEqual(response.status_code, 422)
        self.assertEqual(self.document_calls, [])

    def test_unknown_body_fields_are_rejected(self) -> None:
        with self.client() as client:
            response = client.post(
                "/index/books",
                json={"book": book_payload(9, "New"), "force": True},
                headers={"Authorization": f"Bearer {TOKEN}"},
            )

        self.assertEqual(response.status_code, 422)

    def test_delete_removes_a_book_and_reports_unknown_ids(self) -> None:
        headers = {"Authorization": f"Bearer {TOKEN}"}
        with self.client() as client:
            removed = client.delete("/index/books/4", headers=headers)
            again = client.delete("/index/books/4", headers=headers)
            health = client.get("/health")

        self.assertEqual(removed.status_code, 200)
        self.assertEqual(removed.json()["status"], "removed")
        self.assertEqual(again.status_code, 404)
        self.assertEqual(health.json()["indexedBooks"], 1)

    def test_sync_reports_added_updated_removed(self) -> None:
        headers = {"Authorization": f"Bearer {TOKEN}"}
        payload = {
            "books": [book_payload(1, "Dune"), book_payload(4, "Renamed"), book_payload(7, "Fresh")],
            "prune": True,
        }
        with self.client() as client:
            response = client.post("/index/sync", json=payload, headers=headers)

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(
            (body["unchanged"], body["updated"], body["added"], body["removed"]),
            (1, 1, 1, 0),
        )
        self.assertEqual(body["indexedBooks"], 3)

    def test_sync_prunes_books_that_left_the_catalog(self) -> None:
        headers = {"Authorization": f"Bearer {TOKEN}"}
        with self.client() as client:
            response = client.post(
                "/index/sync",
                json={"books": [book_payload(1, "Dune")], "prune": True},
                headers=headers,
            )
            health = client.get("/health")

        self.assertEqual(response.json()["removed"], 1)
        self.assertEqual(health.json()["indexedBooks"], 1)

    def test_state_lists_document_fingerprints_for_reconcile(self) -> None:
        headers = {"Authorization": f"Bearer {TOKEN}"}
        with self.client() as client:
            anonymous = client.get("/index/state")
            response = client.get("/index/state", headers=headers)

        self.assertEqual(anonymous.status_code, 401)
        body = response.json()
        self.assertEqual(sorted(body["fingerprints"]), ["1", "4"])
        self.assertTrue(body["writable"])
        self.assertEqual(body["indexedBooks"], 2)

    def test_reload_picks_up_an_activated_build(self) -> None:
        headers = {"Authorization": f"Bearer {TOKEN}"}
        with self.client() as client:
            self.build_index(
                self.data_dir,
                [book_payload(1, "Dune"), book_payload(4, "Martian"), book_payload(11, "Third")],
            )
            stale = client.get("/health").json()["indexedBooks"]
            reloaded = client.post("/index/reload", headers=headers)
            fresh = client.get("/health").json()["indexedBooks"]

        self.assertEqual(stale, 2)
        self.assertEqual(reloaded.status_code, 200)
        self.assertEqual(reloaded.json()["indexedBooks"], 3)
        self.assertEqual(fresh, 3)


    def test_sync_fails_fast_when_the_api_key_is_missing(self) -> None:
        class RefusingClient:
            def __init__(self) -> None:
                raise DocumentApiKeyNotConfiguredError("Gemini API key is not configured.")

        headers = {"Authorization": f"Bearer {TOKEN}"}
        payload = {
            "books": [book_payload(i, f"Book {i}") for i in range(1, 101)],
            "prune": False,
        }
        with self.client(sync_embedder=RefusingClient) as client:
            response = client.post("/index/sync", json=payload, headers=headers)
            health = client.get("/health")

        self.assertEqual(response.status_code, 503)
        self.assertIn("API key", response.json()["detail"])
        self.assertEqual(self.document_calls, [])
        self.assertEqual(health.json()["indexedBooks"], 2)

    def test_sync_aborts_on_rate_limit_instead_of_listing_every_book(self) -> None:
        batch = FailingBatchEmbedder(
            TransientEmbeddingProviderError("Gemini returned HTTP 429.", retry_after=2)
        )
        headers = {"Authorization": f"Bearer {TOKEN}"}
        payload = {
            "books": [book_payload(i, f"Book {i}") for i in range(1, 101)],
            "prune": False,
        }
        with self.client(sync_embedder=lambda: batch) as client:
            before = client.get("/index/state", headers=headers).json()["revision"]
            response = client.post("/index/sync", json=payload, headers=headers)
            health = client.get("/health")
            state = client.get("/index/state", headers=headers)

        self.assertEqual(response.status_code, 503)
        self.assertIn("rate limiting", response.json()["detail"])
        self.assertEqual(len(batch.calls), 1, "sync must stop at the first provider error")
        self.assertEqual(batch.entered, 1)
        self.assertEqual(batch.exited, 1)
        self.assertEqual(health.json()["indexedBooks"], 2)
        self.assertEqual(state.json()["revision"], before)

    def test_sync_reuses_one_batch_embedder_and_records_per_book_data_errors(self) -> None:
        class FlakyBatch:
            def __init__(self) -> None:
                self.calls: list[str] = []
                self.entered = 0
                self.exited = 0

            def __call__(self, document: str):
                self.calls.append(document)
                if "RejectMe" in document:
                    raise InvalidEmbeddingError("embedding rejected for this document")
                return stable_embedder(document)

            def __enter__(self) -> "FlakyBatch":
                self.entered += 1
                return self

            def __exit__(self, exc_type, exc_value, traceback) -> bool:
                self.exited += 1
                return False

        batch = FlakyBatch()
        headers = {"Authorization": f"Bearer {TOKEN}"}
        payload = {
            "books": [
                book_payload(1, "Dune"),
                book_payload(5, "RejectMe"),
                book_payload(6, "Fresh"),
            ],
            "prune": False,
        }
        with self.client(sync_embedder=lambda: batch) as client:
            response = client.post("/index/sync", json=payload, headers=headers)
            health = client.get("/health")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["unchanged"], 1)
        self.assertEqual(body["added"], 1)
        self.assertEqual([error["bookId"] for error in body["errors"]], [5])
        self.assertEqual(health.json()["indexedBooks"], 3)
        self.assertEqual(batch.entered, 1)
        self.assertEqual(batch.exited, 1)
        self.assertEqual(len(batch.calls), 2)


if __name__ == "__main__":
    unittest.main()
