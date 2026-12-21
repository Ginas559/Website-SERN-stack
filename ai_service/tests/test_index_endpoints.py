import json
import shutil
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from ai_service.app import create_app
from ai_service.index_builder import build_staging_index
from ai_service.tests.test_index_store import book_payload, stable_embedder


TOKEN = "internal-test-token"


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

    def client(self, token: str | None = TOKEN) -> TestClient:
        def document_embedder(document: str):
            self.document_calls.append(document)
            return stable_embedder(document)

        return TestClient(
            create_app(
                index_dir=self.data_dir,
                embedder=stable_embedder,
                document_embedder=document_embedder,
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


if __name__ == "__main__":
    unittest.main()
