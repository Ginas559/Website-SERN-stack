import hashlib
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

from ai_service.config import VECTOR_DIMENSION
from ai_service.index_builder import (
    EmbeddingProviderError,
    InvalidBookDataError,
    InvalidEmbeddingError,
    build_staging_index,
    validate_artifacts,
)
from ai_service.index_store import IndexStoreError, IndexedBookStore


def stable_embedder(document: str) -> np.ndarray:
    """Deterministic unit vector per document, so re-embedding is comparable."""
    digest = hashlib.sha256(document.encode("utf-8")).digest()
    vector = np.zeros(VECTOR_DIMENSION, dtype=np.float32)
    vector[digest[0] % VECTOR_DIMENSION] = 1.0
    vector[digest[1] % VECTOR_DIMENSION] += 0.5
    return vector / np.linalg.norm(vector)


def book_payload(book_id: int, title: str, description: str = "Desc") -> dict:
    return {
        "id": book_id,
        "title": title,
        "description": description,
        "author": None,
        "publisher": None,
        "publication_year": None,
        "categories": [{"id": 7, "name": "Khoa học"}],
    }


class CountingEmbedder:
    def __init__(self) -> None:
        self.calls: list[str] = []

    def __call__(self, document: str) -> np.ndarray:
        self.calls.append(document)
        return stable_embedder(document)


class IndexedBookStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.embedder = CountingEmbedder()
        self.books = [book_payload(1, "Dune"), book_payload(4, "Martian")]
        self.build_index()
        self.store = IndexedBookStore.load(self.active_dir)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def build_index(self) -> Path:
        snapshot = self.root / "snapshot.json"
        snapshot.write_text(
            json.dumps({"books": self.books}, ensure_ascii=False), encoding="utf-8"
        )
        output_dir = self.root / "active"
        build_staging_index(snapshot, output_dir, stable_embedder)
        self.active_dir = output_dir
        return output_dir

    def revision(self) -> int:
        manifest = json.loads((self.active_dir / "manifest.json").read_text(encoding="utf-8"))
        return manifest.get("revision", 0)

    def test_load_reads_the_active_artifacts(self) -> None:
        self.assertEqual(self.store.indexed_books, 2)
        self.assertEqual(self.store.book_ids, [1, 4])
        self.assertEqual(len(self.store.fingerprints()), 2)

    def test_upsert_of_a_new_book_persists_valid_artifacts(self) -> None:
        status = self.store.upsert(book_payload(9, "Neuromancer"), self.embedder)

        self.assertEqual(status, "added")
        self.assertEqual(self.store.indexed_books, 3)
        self.assertEqual(len(self.embedder.calls), 1)

        manifest = validate_artifacts(self.active_dir)
        self.assertEqual(manifest["vector_count"], 3)
        self.assertEqual(manifest["revision"], 1)

        reloaded = IndexedBookStore.load(self.active_dir)
        self.assertEqual(reloaded.book_ids, [1, 4, 9])

    def test_identical_book_skips_the_embedding_call(self) -> None:
        self.store.upsert(book_payload(1, "Dune", "Desc"), self.embedder)

        self.assertEqual(self.store.upsert(book_payload(1, "Dune", "Desc"), self.embedder), "unchanged")
        self.assertEqual(self.embedder.calls, [])
        self.assertEqual(self.revision(), 0)

    def test_metadata_only_change_refreshes_artifacts_without_embedding(self) -> None:
        changed = book_payload(1, "Dune", "Desc")
        changed["categories"] = [{"id": 8, "name": "Tiểu thuyết"}]

        self.assertEqual(self.store.upsert(changed, self.embedder), "updated")
        self.assertEqual(self.embedder.calls, [])

        metadata = json.loads((self.active_dir / "books_metadata.json").read_text(encoding="utf-8"))
        self.assertEqual(metadata[0]["categories"], [{"id": 8, "name": "Tiểu thuyết"}])

    def test_title_change_re_embeds_and_search_sees_the_new_book(self) -> None:
        before = [result["bookId"] for result in self.store.search(
            stable_embedder("title: Neuromancer | text: Desc"), 3
        )]
        self.assertNotIn(99, before)

        self.store.upsert(book_payload(99, "Neuromancer"), self.embedder)
        self.assertEqual(len(self.embedder.calls), 1)

        after = self.store.search(stable_embedder("title: Neuromancer | text: Desc"), 3)
        self.assertEqual(after[0]["bookId"], 99)

    def test_remove_drops_the_book_from_disk_and_memory(self) -> None:
        self.assertTrue(self.store.remove(4))
        self.assertFalse(self.store.remove(4))

        self.assertEqual(self.store.book_ids, [1])
        self.assertEqual(IndexedBookStore.load(self.active_dir).book_ids, [1])
        validate_artifacts(self.active_dir)

    def test_sync_reports_every_change_kind(self) -> None:
        self.store.upsert(book_payload(5, "Old title"), self.embedder)
        revision_before = self.revision()

        report = self.store.sync(
            [book_payload(1, "Dune"), book_payload(5, "New title"), book_payload(6, "Fresh")],
            self.embedder,
            prune=True,
        )

        self.assertEqual(report["unchanged"], 1)
        self.assertEqual(report["updated"], 1)
        self.assertEqual(report["added"], 1)
        self.assertEqual(report["removed"], 1)
        self.assertEqual(report["errors"], [])
        self.assertEqual(self.store.book_ids, [1, 5, 6])
        self.assertEqual(report["indexedBooks"], 3)
        self.assertEqual(self.revision() - revision_before, 1)
        self.assertEqual(len(self.embedder.calls), 3)

    def test_sync_without_prune_keeps_unlisted_books(self) -> None:
        report = self.store.sync([book_payload(1, "Renamed")], self.embedder, prune=False)

        self.assertEqual(report["updated"], 1)
        self.assertEqual(report["removed"], 0)
        self.assertEqual(self.store.book_ids, [1, 4])

    def test_sync_propagates_provider_errors_and_restores_memory(self) -> None:
        class FailingEmbedder(CountingEmbedder):
            def __call__(self, document: str) -> np.ndarray:
                vector = super().__call__(document)
                if "Fresh" in document:
                    raise EmbeddingProviderError("Gemini rejected the embedding request.")
                return vector

        embedder = FailingEmbedder()
        with self.assertRaises(EmbeddingProviderError):
            self.store.sync(
                [book_payload(5, "Halfway"), book_payload(6, "Fresh")],
                embedder,
                prune=False,
            )

        self.assertEqual(self.store.book_ids, [1, 4])
        self.assertEqual(self.revision(), 0)
        reloaded = IndexedBookStore.load(self.active_dir)
        self.assertEqual(reloaded.book_ids, [1, 4])

    def test_sync_keeps_processing_after_a_per_book_embedding_error(self) -> None:
        class RejectingEmbedder(CountingEmbedder):
            def __call__(self, document: str) -> np.ndarray:
                if "RejectMe" in document:
                    raise InvalidEmbeddingError("embedding rejected")
                return super().__call__(document)

        report = self.store.sync(
            [book_payload(5, "RejectMe"), book_payload(6, "Fresh")],
            RejectingEmbedder(),
            prune=False,
        )

        self.assertEqual(report["added"], 1)
        self.assertEqual([error["bookId"] for error in report["errors"]], [5])
        self.assertEqual(self.store.book_ids, [1, 4, 6])

    def test_removing_the_last_book_is_refused(self) -> None:
        self.store.remove(4)

        with self.assertRaises(IndexStoreError):
            self.store.remove(1)
        self.assertEqual(self.store.book_ids, [1])

    def test_book_without_title_is_rejected(self) -> None:
        with self.assertRaises(InvalidBookDataError):
            self.store.upsert({"id": 3, "title": "   "}, self.embedder)


if __name__ == "__main__":
    unittest.main()
