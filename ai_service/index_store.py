from __future__ import annotations

import io
import json
import os
import re
import tempfile
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import faiss
import numpy as np

from .config import MODEL_NAME, VECTOR_DIMENSION
from .index_builder import (
    DOCUMENT_FORMAT_VERSION,
    EMBEDDINGS_FILE,
    INDEX_FILE,
    INDEX_TYPE,
    METADATA_FILE,
    METRIC,
    NORMALIZATION,
    ArtifactValidationError,
    InvalidBookDataError,
    InvalidEmbeddingError,
    _metadata_ids,
    _normalize_books,
    _sha256_bytes,
    build_document,
    validate_artifacts,
    validate_embedding,
)

HEX64 = re.compile(r"[0-9a-f]{64}")
MANIFEST_FILE = "manifest.json"


class IndexStoreError(Exception):
    pass


class IndexStoreLoadError(IndexStoreError):
    pass


def document_fingerprint(book: Mapping[str, Any]) -> str:
    return _sha256_bytes(build_document(book).encode("utf-8"))


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _atomic_write(path: Path, content: bytes) -> None:
    temp_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    with temp_path.open("wb") as handle:
        handle.write(content)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temp_path, path)


class IndexedBookStore:
    """In-process FAISS index plus the artifacts that describe it.

    Every mutation rebuilds the vector matrix from scratch instead of patching
    the IDMap in place, so the persisted artifacts always satisfy the ordering
    and reconstruction checks in validate_artifacts().
    """

    def __init__(
        self,
        data_dir: Path,
        books: Sequence[Mapping[str, Any]],
        vectors: np.ndarray,
        manifest: Mapping[str, Any],
    ) -> None:
        self.data_dir = Path(data_dir)
        self._books: dict[int, dict[str, Any]] = {
            int(book["id"]): dict(book) for book in books
        }
        self._vectors: dict[int, np.ndarray] = {
            book_id: vectors[row] for row, book_id in enumerate(sorted(self._books))
        }
        self._fingerprints: dict[int, str] = {
            book_id: document_fingerprint(self._books[book_id])
            for book_id in self._books
        }
        self._manifest: dict[str, Any] = dict(manifest)
        self._index = self._build_index()
        self._lock = threading.RLock()

    @classmethod
    def load(cls, data_dir: Path) -> "IndexedBookStore":
        data_dir = Path(data_dir)
        try:
            manifest = validate_artifacts(data_dir)
            metadata = json.loads((data_dir / METADATA_FILE).read_text(encoding="utf-8"))
            vectors = np.load(data_dir / EMBEDDINGS_FILE, allow_pickle=False)
        except (ArtifactValidationError, OSError, ValueError, RuntimeError) as error:
            raise IndexStoreLoadError(
                f"Active index directory is not loadable: {error}"
            ) from error

        books = _normalize_books(metadata)
        if [book["id"] for book in books] != _metadata_ids(metadata):
            raise IndexStoreLoadError("Metadata rows do not match the validated index.")

        return cls(data_dir=data_dir, books=books, vectors=vectors, manifest=manifest)

    @classmethod
    def build(cls, data_dir: Path, books: Sequence[Mapping[str, Any]], vectors: np.ndarray) -> "IndexedBookStore":
        return cls(data_dir=Path(data_dir), books=books, vectors=vectors, manifest={})

    @property
    def indexed_books(self) -> int:
        return len(self._books)

    @property
    def book_ids(self) -> list[int]:
        return sorted(self._books)

    def fingerprints(self) -> dict[int, str]:
        return dict(self._fingerprints)

    def state(self) -> dict[str, Any]:
        return {
            "buildId": self._manifest.get("build_id"),
            "revision": self._manifest.get("revision", 0),
            "indexedBooks": self.indexed_books,
            "updatedAt": self._manifest.get("updated_at") or self._manifest.get("created_at"),
            "model": MODEL_NAME,
            "dimension": VECTOR_DIMENSION,
        }

    def _build_index(self) -> faiss.IndexIDMap2:
        ids = sorted(self._books)
        if not ids:
            return faiss.IndexIDMap2(faiss.IndexFlatIP(VECTOR_DIMENSION))
        matrix = np.ascontiguousarray(
            np.stack([self._vectors[book_id] for book_id in ids]), dtype=np.float32
        )
        index = faiss.IndexIDMap2(faiss.IndexFlatIP(VECTOR_DIMENSION))
        index.add_with_ids(matrix, np.asarray(ids, dtype=np.int64))
        return index

    def needs_embedding(self, book: Mapping[str, Any]) -> bool:
        book_id = int(book["id"])
        return self._fingerprints.get(book_id) != document_fingerprint(book)

    def search(self, vector: np.ndarray, top_k: int) -> list[dict[str, float | int]]:
        query = validate_embedding(vector)
        with self._lock:
            if self.indexed_books == 0:
                return []
            scores, book_ids = self._index.search(
                np.ascontiguousarray(query.reshape(1, VECTOR_DIMENSION), dtype=np.float32),
                min(top_k, self.indexed_books),
            )
        return [
            {"bookId": int(book_id), "score": float(score)}
            for score, book_id in zip(scores[0], book_ids[0])
            if book_id != -1
        ]

    def _apply(self, book_id: int, book: Mapping[str, Any] | None, vector: np.ndarray | None) -> None:
        if book is None:
            self._books.pop(book_id, None)
            self._vectors.pop(book_id, None)
            self._fingerprints.pop(book_id, None)
        else:
            self._books[book_id] = dict(book)
            self._fingerprints[book_id] = document_fingerprint(book)
            if vector is not None:
                self._vectors[book_id] = vector
        self._index = self._build_index()

    def _committed(self, book_id: int, previous: tuple) -> None:
        stored_book, stored_vector, stored_fingerprint = previous
        self._apply(book_id, stored_book, stored_vector)
        if stored_book is not None:
            self._fingerprints[book_id] = stored_fingerprint

    def upsert(self, book: Mapping[str, Any], embedder: Callable[[str], Any], persist: bool = True) -> str:
        book = _normalize_books([book])[0]
        book_id = int(book["id"])

        with self._lock:
            known = book_id in self._books
            unchanged = known and self._fingerprints[book_id] == document_fingerprint(book)
            metadata_only = unchanged and self._books[book_id] != book
            previous = (
                self._books.get(book_id),
                self._vectors.get(book_id),
                self._fingerprints.get(book_id),
            )

            vector = None if unchanged else validate_embedding(embedder(build_document(book)))
            try:
                self._apply(book_id, book, vector)
            except ValueError:
                self._committed(book_id, previous)
                raise

            if unchanged and not metadata_only:
                return "unchanged"
            if not persist:
                return "updated" if known else "added"
            try:
                self._persist()
            except IndexStoreError:
                self._committed(book_id, previous)
                raise
            return "updated" if known else "added"

    def remove(self, book_id: int, persist: bool = True) -> bool:
        with self._lock:
            if book_id not in self._books:
                return False
            if len(self._books) == 1:
                raise IndexStoreError(
                    "Removing the last indexed book would leave an empty index; rebuild instead."
                )
            previous = (self._books[book_id], self._vectors[book_id], self._fingerprints[book_id])
            self._apply(book_id, None, None)
            if not persist:
                return True
            try:
                self._persist()
            except IndexStoreError:
                self._committed(book_id, previous)
                raise
            return True

    def sync(
        self,
        books: Sequence[Mapping[str, Any]],
        embedder: Callable[[str], Any],
        prune: bool,
    ) -> dict[str, Any]:
        normalized = _normalize_books(books) if books else []
        report = {"added": 0, "updated": 0, "unchanged": 0, "removed": 0, "errors": []}
        with self._lock:
            snapshot = (dict(self._books), dict(self._vectors), dict(self._fingerprints))

            try:
                for book in normalized:
                    try:
                        report[self.upsert(book, embedder, persist=False)] += 1
                    except (InvalidEmbeddingError, InvalidBookDataError) as error:
                        report["errors"].append({"bookId": book["id"], "reason": str(error)})

                if prune:
                    wanted = {int(book["id"]) for book in normalized}
                    for book_id in [bid for bid in self.book_ids if bid not in wanted]:
                        if len(self._books) == 1:
                            report["errors"].append({
                                "bookId": book_id,
                                "reason": "pruning would leave the index empty",
                            })
                            break
                        if self.remove(book_id, persist=False):
                            report["removed"] += 1
            except Exception:
                # Provider-level failures (missing API key, rate limit, unknown
                # outcome) must abort the batch without leaving half-applied
                # in-memory mutations behind.
                self._books, self._vectors, self._fingerprints = snapshot
                self._index = self._build_index()
                raise

            changed = report["added"] or report["updated"] or report["removed"]
            if changed:
                try:
                    self._persist()
                except IndexStoreError:
                    self._books, self._vectors, self._fingerprints = snapshot
                    self._index = self._build_index()
                    raise

            report["indexedBooks"] = self.indexed_books
            return report

    def _persist(self) -> None:
        ids = sorted(self._books)
        if not ids:
            raise IndexStoreError("An index with no books cannot be activated.")

        matrix = np.ascontiguousarray(
            np.stack([self._vectors[book_id] for book_id in ids]), dtype=np.float32
        )
        metadata_bytes = (
            json.dumps([self._books[book_id] for book_id in ids], ensure_ascii=False, indent=2)
            + "\n"
        ).encode("utf-8")

        with tempfile.TemporaryDirectory(prefix=".index-sync-") as temp_dir:
            temp_index = Path(temp_dir) / INDEX_FILE
            faiss.write_index(self._index, str(temp_index))
            index_bytes = temp_index.read_bytes()

        embeddings_bytes = _npy_bytes(matrix)
        file_bytes = {
            METADATA_FILE: metadata_bytes,
            EMBEDDINGS_FILE: embeddings_bytes,
            INDEX_FILE: index_bytes,
        }

        source_checksum = self._manifest.get("source_snapshot_sha256")
        if not isinstance(source_checksum, str) or not HEX64.fullmatch(source_checksum):
            source_checksum = _sha256_bytes(
                json.dumps(ids, separators=(",", ":")).encode("utf-8")
            )

        manifest = {
            "schema_version": 1,
            "build_id": self._manifest.get("build_id") or str(uuid.uuid4()),
            "created_at": self._manifest.get("created_at") or _utc_now(),
            "updated_at": _utc_now(),
            "revision": int(self._manifest.get("revision", 0)) + 1,
            "source_snapshot_sha256": source_checksum,
            "model": MODEL_NAME,
            "dimension": VECTOR_DIMENSION,
            "document_format_version": DOCUMENT_FORMAT_VERSION,
            "vector_count": len(ids),
            "index_type": INDEX_TYPE,
            "metric": METRIC,
            "normalization": NORMALIZATION,
            "metadata_file": METADATA_FILE,
            "embeddings_file": EMBEDDINGS_FILE,
            "index_file": INDEX_FILE,
            "ids_sha256": _sha256_bytes(json.dumps(ids, separators=(",", ":")).encode("utf-8")),
            "files": {name: _sha256_bytes(payload) for name, payload in file_bytes.items()},
        }

        self.data_dir.mkdir(parents=True, exist_ok=True)
        try:
            for name, payload in file_bytes.items():
                _atomic_write(self.data_dir / name, payload)
            _atomic_write(
                self.data_dir / MANIFEST_FILE,
                (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8"),
            )
        except OSError as error:
            raise IndexStoreError(f"Persisting the index failed: {error}") from error

        try:
            validate_artifacts(self.data_dir)
        except ArtifactValidationError as error:
            raise IndexStoreError(f"Persisted index failed validation: {error}") from error

        self._manifest = manifest


def _npy_bytes(matrix: np.ndarray) -> bytes:
    buffer = io.BytesIO()
    np.save(buffer, matrix, allow_pickle=False)
    return buffer.getvalue()
