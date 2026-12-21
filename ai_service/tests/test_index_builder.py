import json
import tempfile
import unittest
from pathlib import Path

import faiss
import numpy as np

from ai_service.config import AI_DATA_DIR, VECTOR_DIMENSION
from ai_service.faiss_index import BookFaissIndex
from ai_service.index_builder import (
    ArtifactValidationError,
    EmbeddingOutcomeUnknownError,
    EmbeddingProviderError,
    IndexBuildError,
    InvalidBookDataError,
    InvalidEmbeddingError,
    TransientEmbeddingProviderError,
    build_document,
    build_staging_index,
    generate_embedding_checkpoint,
    validate_artifacts,
    validate_embedding_checkpoint,
    validate_embedding,
)


def book(book_id: int, title: str, description: str | None = "Description") -> dict:
    return {
        "id": book_id,
        "title": title,
        "description": description,
        "author": None,
        "publisher": None,
        "publication_year": None,
        "categories": [],
    }


class FakeEmbedder:
    def __init__(self, fail_on_call: int | None = None) -> None:
        self.calls: list[str] = []
        self.fail_on_call = fail_on_call

    def __call__(self, document: str) -> np.ndarray:
        self.calls.append(document)
        if len(self.calls) == self.fail_on_call:
            raise EmbeddingProviderError("mock provider failure")
        vector = np.zeros(VECTOR_DIMENSION, dtype=np.float32)
        vector[len(self.calls) - 1] = float(len(self.calls))
        return vector


class IndexBuilderTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.snapshot_path = self.root / "snapshot.json"
        self.output_dir = self.root / "staging-build"

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def write_snapshot(self, books: list[dict]) -> None:
        self.snapshot_path.write_text(
            json.dumps({"schema_version": 1, "books": books}, ensure_ascii=False),
            encoding="utf-8",
        )

    def test_document_uses_embedding_2_title_text_format_and_normalizes_text(self) -> None:
        document = build_document(
            {
                "title": "  Tiếng Việt  ",
                "description": "<p>Sách   có dấu&nbsp;</p><p>và nội dung.</p>",
            }
        )

        self.assertEqual(
            document,
            "title: Tiếng Việt | text: Sách có dấu và nội dung.",
        )

    def test_document_falls_back_to_title_when_description_is_null(self) -> None:
        self.assertEqual(
            build_document({"title": "Bình yên", "description": None}),
            "title: Bình yên | text: Bình yên",
        )

    def test_document_rejects_missing_title(self) -> None:
        with self.assertRaises(InvalidBookDataError):
            build_document({"title": "   ", "description": "Text"})

    def test_embedding_is_validated_and_l2_normalized(self) -> None:
        vector = validate_embedding([3.0] + [0.0] * (VECTOR_DIMENSION - 1))

        self.assertEqual(vector.shape, (VECTOR_DIMENSION,))
        self.assertEqual(vector.dtype, np.float32)
        self.assertTrue(np.isfinite(vector).all())
        self.assertAlmostEqual(float(np.linalg.norm(vector)), 1.0)

    def test_embedding_rejects_wrong_dimension_nonfinite_and_zero_vectors(self) -> None:
        invalid_vectors = [
            [1.0, 2.0],
            [float("nan")] + [0.0] * (VECTOR_DIMENSION - 1),
            [float("inf")] + [0.0] * (VECTOR_DIMENSION - 1),
            [0.0] * VECTOR_DIMENSION,
        ]

        for vector in invalid_vectors:
            with self.subTest(vector_length=len(vector)):
                with self.assertRaises(InvalidEmbeddingError):
                    validate_embedding(vector)

    def test_build_writes_consistent_faiss_index_and_manifest_to_staging(self) -> None:
        self.write_snapshot(
            [
                book(202, "Second"),
                {
                    **book(101, "First", "A description"),
                    "categories": [{"id": 3, "name": "History"}],
                },
            ]
        )
        embedder = FakeEmbedder()

        manifest = build_staging_index(
            self.snapshot_path,
            self.output_dir,
            embedder,
        )
        loaded_manifest = validate_artifacts(
            self.output_dir,
            expected_ids=[101, 202],
        )
        metadata = json.loads(
            (self.output_dir / "books_metadata.json").read_text(encoding="utf-8")
        )
        embeddings = np.load(self.output_dir / "book_embeddings.npy", allow_pickle=False)
        index = faiss.read_index(str(self.output_dir / "books.index"))
        runtime_index = BookFaissIndex.load(self.output_dir)

        self.assertEqual(manifest["build_id"], loaded_manifest["build_id"])
        self.assertEqual([record["id"] for record in metadata], [101, 202])
        self.assertEqual(embeddings.shape, (2, VECTOR_DIMENSION))
        self.assertEqual(faiss.vector_to_array(index.id_map).tolist(), [101, 202])
        self.assertEqual(runtime_index.indexed_books, 2)
        self.assertEqual(len(embedder.calls), 2)
        self.assertNotEqual(self.output_dir, AI_DATA_DIR)

    def test_partial_provider_failure_does_not_create_output_directory(self) -> None:
        self.write_snapshot([book(11, "One"), book(12, "Two")])
        embedder = FakeEmbedder(fail_on_call=2)

        with self.assertRaisesRegex(EmbeddingProviderError, "book ID 12"):
            build_staging_index(self.snapshot_path, self.output_dir, embedder)

        self.assertFalse(self.output_dir.exists())
        self.assertEqual(len(embedder.calls), 2)

    def test_duplicate_book_ids_are_rejected_before_provider_calls(self) -> None:
        self.write_snapshot([book(11, "One"), book(11, "Duplicate")])
        embedder = FakeEmbedder()

        with self.assertRaisesRegex(InvalidBookDataError, "Duplicate book ID"):
            build_staging_index(self.snapshot_path, self.output_dir, embedder)

        self.assertEqual(embedder.calls, [])
        self.assertFalse(self.output_dir.exists())

    def test_missing_expected_ids_fail_validation(self) -> None:
        self.write_snapshot([book(11, "One"), book(12, "Two")])
        build_staging_index(self.snapshot_path, self.output_dir, FakeEmbedder())

        with self.assertRaisesRegex(ArtifactValidationError, "expected snapshot IDs"):
            validate_artifacts(self.output_dir, expected_ids=[11])

    def test_checksum_mismatch_fails_validation(self) -> None:
        self.write_snapshot([book(11, "One")])
        build_staging_index(self.snapshot_path, self.output_dir, FakeEmbedder())
        metadata_path = self.output_dir / "books_metadata.json"
        metadata_path.write_text(metadata_path.read_text(encoding="utf-8") + " ", encoding="utf-8")

        with self.assertRaisesRegex(ArtifactValidationError, "checksum mismatch"):
            validate_artifacts(self.output_dir)

    def test_build_refuses_active_index_directory(self) -> None:
        self.write_snapshot([book(11, "One")])
        active_child = AI_DATA_DIR / "staging-checkpoint-5a"

        with self.assertRaisesRegex(IndexBuildError, "outside the active AI index"):
            build_staging_index(self.snapshot_path, active_child, FakeEmbedder())

        self.assertFalse(active_child.exists())

    def test_build_refuses_to_overwrite_an_existing_staging_directory(self) -> None:
        self.write_snapshot([book(11, "One")])
        self.output_dir.mkdir()
        embedder = FakeEmbedder()

        with self.assertRaisesRegex(IndexBuildError, "already exists"):
            build_staging_index(self.snapshot_path, self.output_dir, embedder)

        self.assertEqual(embedder.calls, [])

    def test_embedding_checkpoint_resumes_without_duplicate_provider_calls(self) -> None:
        self.write_snapshot([book(11, "One"), book(12, "Two")])
        first_embedder = FakeEmbedder()

        manifest = generate_embedding_checkpoint(
            self.snapshot_path,
            self.output_dir,
            first_embedder,
            request_interval=0,
        )
        self.assertEqual(len(first_embedder.calls), 2)
        self.assertEqual(manifest["ids"], [11, 12])
        self.assertTrue((self.output_dir / "embedding_checkpoint.sqlite3").is_file())
        self.assertTrue((self.output_dir / "book_embeddings.npy").is_file())
        self.assertFalse((self.output_dir / "books.index").exists())
        validate_embedding_checkpoint(self.snapshot_path, self.output_dir)

        class NoCallEmbedder:
            def __call__(self, _document: str) -> np.ndarray:
                raise AssertionError("A completed checkpoint must not call the provider.")

        resumed_manifest = generate_embedding_checkpoint(
            self.snapshot_path,
            self.output_dir,
            NoCallEmbedder(),
            request_interval=0,
        )
        self.assertEqual(resumed_manifest, manifest)

    def test_embedding_checkpoint_persists_partial_failure_and_blocks_unsafe_resume(self) -> None:
        self.write_snapshot([book(11, "One"), book(12, "Two")])
        embedder = FakeEmbedder(fail_on_call=2)

        with self.assertRaisesRegex(IndexBuildError, "book ID 12"):
            generate_embedding_checkpoint(
                self.snapshot_path,
                self.output_dir,
                embedder,
                request_interval=0,
            )

        self.assertFalse((self.output_dir / "book_embeddings.npy").exists())
        self.assertFalse((self.output_dir / "embedding_manifest.json").exists())

        no_call_embedder = FakeEmbedder()
        with self.assertRaisesRegex(IndexBuildError, "manual review"):
            generate_embedding_checkpoint(
                self.snapshot_path,
                self.output_dir,
                no_call_embedder,
                request_interval=0,
            )
        self.assertEqual(no_call_embedder.calls, [])

    def test_embedding_checkpoint_retries_only_explicit_transient_failures(self) -> None:
        self.write_snapshot([book(11, "One")])

        class RetryOnceEmbedder:
            def __init__(self) -> None:
                self.calls = 0

            def __call__(self, _document: str) -> np.ndarray:
                self.calls += 1
                if self.calls == 1:
                    raise TransientEmbeddingProviderError(
                        "mock rate limit",
                        retry_after=0,
                    )
                vector = np.zeros(VECTOR_DIMENSION, dtype=np.float32)
                vector[0] = 1.0
                return vector

        embedder = RetryOnceEmbedder()
        sleeps: list[float] = []
        generate_embedding_checkpoint(
            self.snapshot_path,
            self.output_dir,
            embedder,
            request_interval=0,
            sleeper=sleeps.append,
        )
        self.assertEqual(embedder.calls, 2)
        self.assertEqual(len(sleeps), 1)

    def test_embedding_checkpoint_does_not_retry_unknown_request_outcome(self) -> None:
        self.write_snapshot([book(11, "One")])

        class UnknownOutcomeEmbedder:
            def __init__(self) -> None:
                self.calls = 0

            def __call__(self, _document: str) -> np.ndarray:
                self.calls += 1
                raise EmbeddingOutcomeUnknownError("mock timeout")

        embedder = UnknownOutcomeEmbedder()
        with self.assertRaisesRegex(EmbeddingOutcomeUnknownError, "automatic retry stopped"):
            generate_embedding_checkpoint(
                self.snapshot_path,
                self.output_dir,
                embedder,
                request_interval=0,
            )
        self.assertEqual(embedder.calls, 1)

        no_call_embedder = FakeEmbedder()
        with self.assertRaisesRegex(IndexBuildError, "manual review"):
            generate_embedding_checkpoint(
                self.snapshot_path,
                self.output_dir,
                no_call_embedder,
                request_interval=0,
            )
        self.assertEqual(no_call_embedder.calls, [])

    def test_embedding_checkpoint_rejects_snapshot_mismatch_before_provider_call(self) -> None:
        self.write_snapshot([book(11, "Original")])
        generate_embedding_checkpoint(
            self.snapshot_path,
            self.output_dir,
            FakeEmbedder(),
            request_interval=0,
        )
        self.write_snapshot([book(11, "Changed")])
        no_call_embedder = FakeEmbedder()

        with self.assertRaisesRegex(IndexBuildError, "current snapshot"):
            generate_embedding_checkpoint(
                self.snapshot_path,
                self.output_dir,
                no_call_embedder,
                request_interval=0,
            )
        self.assertEqual(no_call_embedder.calls, [])

    def test_embedding_checkpoint_validator_detects_checksum_mismatch(self) -> None:
        self.write_snapshot([book(11, "One")])
        generate_embedding_checkpoint(
            self.snapshot_path,
            self.output_dir,
            FakeEmbedder(),
            request_interval=0,
        )
        embeddings_path = self.output_dir / "book_embeddings.npy"
        embeddings_path.write_bytes(embeddings_path.read_bytes() + b"corrupt")

        with self.assertRaisesRegex(ArtifactValidationError, "manifest"):
            validate_embedding_checkpoint(self.snapshot_path, self.output_dir)

    def test_embedding_checkpoint_refuses_active_index_directory(self) -> None:
        self.write_snapshot([book(11, "One")])
        active_child = AI_DATA_DIR / "checkpoint-test"

        with self.assertRaisesRegex(IndexBuildError, "outside the active AI index"):
            generate_embedding_checkpoint(
                self.snapshot_path,
                active_child,
                FakeEmbedder(),
                request_interval=0,
            )
        self.assertFalse(active_child.exists())


if __name__ == "__main__":
    unittest.main()
