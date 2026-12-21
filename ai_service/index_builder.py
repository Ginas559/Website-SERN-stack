import hashlib
import html
import io
import json
import os
import random
import re
import sqlite3
import tempfile
import time
import unicodedata
import uuid
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import faiss
import numpy as np

from .config import AI_DATA_DIR, MODEL_NAME, VECTOR_DIMENSION


DOCUMENT_FORMAT_VERSION = "gemini-embedding-2-title-text-v1"
INDEX_TYPE = "IndexIDMap2(IndexFlatIP)"
METRIC = "inner_product"
NORMALIZATION = "l2"
METADATA_FILE = "books_metadata.json"
EMBEDDINGS_FILE = "book_embeddings.npy"
INDEX_FILE = "books.index"
ARTIFACT_FILES = (METADATA_FILE, EMBEDDINGS_FILE, INDEX_FILE)
MAX_SQL_INT = 2_147_483_647
_BLOCK_TAGS = {"br", "div", "li", "ol", "p", "section", "ul"}


class IndexBuildError(Exception):
    pass


class InvalidBookDataError(IndexBuildError):
    pass


class InvalidEmbeddingError(IndexBuildError):
    pass


class EmbeddingProviderError(IndexBuildError):
    pass


class TransientEmbeddingProviderError(EmbeddingProviderError):
    def __init__(self, message: str, retry_after: float | None = None) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class EmbeddingOutcomeUnknownError(EmbeddingProviderError):
    pass


class ArtifactValidationError(IndexBuildError):
    pass


class _VisibleTextParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self.parts.append(data)

    def handle_starttag(self, tag: str, _attrs: list[tuple[str, str | None]]) -> None:
        _ = _attrs
        if tag in _BLOCK_TAGS:
            self.parts.append(" ")

    def handle_endtag(self, tag: str) -> None:
        if tag in _BLOCK_TAGS:
            self.parts.append(" ")


def _text(value: Any, field_name: str, allow_none: bool = False) -> str:
    if value is None and allow_none:
        return ""
    if not isinstance(value, str):
        raise InvalidBookDataError(f"{field_name} must be a string.")

    parser = _VisibleTextParser()
    parser.feed(html.unescape(value))
    plain_text = "".join(parser.parts) if "<" in value else html.unescape(value)
    normalized = unicodedata.normalize("NFC", plain_text)
    return re.sub(r"\s+", " ", normalized).strip()


def _book_id(value: Any) -> int:
    if type(value) is not int or value <= 0 or value > MAX_SQL_INT:
        raise InvalidBookDataError("Book IDs must be positive SQL Server int values.")
    return value


def build_document(book: Mapping[str, Any]) -> str:
    title = _text(book.get("title"), "book.title")
    if not title:
        raise InvalidBookDataError("Book title must not be empty.")

    description = _text(book.get("description"), "book.description", allow_none=True)
    content = description or title
    return f"title: {title} | text: {content}"


def validate_embedding(values: Sequence[float] | np.ndarray) -> np.ndarray:
    try:
        vector = np.asarray(values, dtype=np.float32)
    except (TypeError, ValueError, OverflowError):
        raise InvalidEmbeddingError("Embedding values are not numeric.") from None

    if vector.shape != (VECTOR_DIMENSION,) or not np.isfinite(vector).all():
        raise InvalidEmbeddingError(
            f"Embedding must contain {VECTOR_DIMENSION} finite values."
        )

    norm = float(np.linalg.norm(vector.astype(np.float64)))
    if not np.isfinite(norm) or norm == 0:
        raise InvalidEmbeddingError("Embedding must have a finite, non-zero norm.")

    normalized = np.ascontiguousarray(vector / norm, dtype=np.float32)
    if not np.isfinite(normalized).all():
        raise InvalidEmbeddingError("Normalized embedding contains non-finite values.")
    return normalized


def _normalize_books(books: Any) -> list[dict[str, Any]]:
    if not isinstance(books, list) or not books:
        raise InvalidBookDataError("Snapshot must contain at least one book.")

    normalized: list[dict[str, Any]] = []
    seen_ids: set[int] = set()
    for book in books:
        if not isinstance(book, Mapping):
            raise InvalidBookDataError("Each snapshot book must be an object.")

        book_id = _book_id(book.get("id"))
        if book_id in seen_ids:
            raise InvalidBookDataError(f"Duplicate book ID: {book_id}.")
        seen_ids.add(book_id)

        title = _text(book.get("title"), "book.title")
        if not title:
            raise InvalidBookDataError(f"Book ID {book_id} has no valid title.")

        description = _text(
            book.get("description"),
            "book.description",
            allow_none=True,
        )
        author = _text(book.get("author"), "book.author", allow_none=True) or None
        publisher = _text(book.get("publisher"), "book.publisher", allow_none=True) or None
        year = book.get("publication_year")
        if year is not None and (type(year) is not int or year < -32768 or year > 32767):
            raise InvalidBookDataError(f"Book ID {book_id} has an invalid publication year.")

        categories = book.get("categories", [])
        if categories is None:
            categories = []
        if not isinstance(categories, list):
            raise InvalidBookDataError(f"Book ID {book_id} categories must be a list.")

        normalized_categories: list[dict[str, Any]] = []
        seen_category_ids: set[int] = set()
        for category in categories:
            if not isinstance(category, Mapping):
                raise InvalidBookDataError(
                    f"Book ID {book_id} contains an invalid category."
                )
            category_id = _book_id(category.get("id"))
            if category_id in seen_category_ids:
                continue
            category_name = _text(
                category.get("name"),
                "category.name",
                allow_none=True,
            ) or None
            seen_category_ids.add(category_id)
            normalized_categories.append({"id": category_id, "name": category_name})

        normalized.append(
            {
                "id": book_id,
                "title": title,
                "description": description or None,
                "author": author,
                "publisher": publisher,
                "publication_year": year,
                "categories": sorted(
                    normalized_categories,
                    key=lambda category: category["id"],
                ),
            }
        )

    return sorted(normalized, key=lambda book: book["id"])


def _sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as artifact:
        for chunk in iter(lambda: artifact.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _assert_output_outside_active_index(output_dir: Path) -> Path:
    resolved = output_dir.resolve()
    active = AI_DATA_DIR.resolve()
    try:
        resolved.relative_to(active)
    except ValueError:
        return resolved
    raise IndexBuildError("Build output must be outside the active AI index directory.")


def _metadata_ids(metadata: Any) -> list[int]:
    if not isinstance(metadata, list):
        raise ArtifactValidationError("Metadata must be a list.")

    ids: list[int] = []
    for record in metadata:
        if not isinstance(record, dict):
            raise ArtifactValidationError("Metadata records must be objects.")
        try:
            ids.append(_book_id(record.get("id")))
        except InvalidBookDataError as error:
            raise ArtifactValidationError(str(error)) from None

    if len(set(ids)) != len(ids):
        raise ArtifactValidationError("Metadata contains duplicate book IDs.")
    return ids


def validate_artifacts(
    output_dir: Path,
    expected_ids: Sequence[int] | None = None,
) -> dict[str, Any]:
    output_dir = Path(output_dir)
    try:
        manifest = json.loads((output_dir / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        raise ArtifactValidationError("Manifest is missing or invalid.") from None

    expected_manifest = {
        "schema_version": 1,
        "model": MODEL_NAME,
        "dimension": VECTOR_DIMENSION,
        "document_format_version": DOCUMENT_FORMAT_VERSION,
        "index_type": INDEX_TYPE,
        "metric": METRIC,
        "normalization": NORMALIZATION,
        "metadata_file": METADATA_FILE,
        "embeddings_file": EMBEDDINGS_FILE,
        "index_file": INDEX_FILE,
    }
    if not isinstance(manifest, dict) or any(
        manifest.get(key) != value for key, value in expected_manifest.items()
    ):
        raise ArtifactValidationError("Manifest configuration is incompatible.")

    vector_count = manifest.get("vector_count")
    if type(vector_count) is not int or vector_count <= 0:
        raise ArtifactValidationError("Manifest vector count is invalid.")
    if not isinstance(manifest.get("build_id"), str) or not manifest["build_id"].strip():
        raise ArtifactValidationError("Manifest build ID is invalid.")
    created_at = manifest.get("created_at")
    if not isinstance(created_at, str) or not created_at.strip():
        raise ArtifactValidationError("Manifest creation timestamp is invalid.")
    try:
        datetime.fromisoformat(created_at.replace("Z", "+00:00"))
    except ValueError:
        raise ArtifactValidationError("Manifest creation timestamp is invalid.") from None

    files = manifest.get("files")
    if not isinstance(files, dict) or set(files) != set(ARTIFACT_FILES):
        raise ArtifactValidationError("Manifest artifact checksums are incomplete.")

    for filename in ARTIFACT_FILES:
        try:
            actual_checksum = _sha256_file(output_dir / filename)
        except OSError:
            raise ArtifactValidationError(f"Artifact is missing: {filename}.") from None
        if files.get(filename) != actual_checksum:
            raise ArtifactValidationError(f"Artifact checksum mismatch: {filename}.")

    try:
        metadata = json.loads(
            (output_dir / METADATA_FILE).read_text(encoding="utf-8")
        )
        embeddings = np.load(output_dir / EMBEDDINGS_FILE, allow_pickle=False)
        index = faiss.read_index(str(output_dir / INDEX_FILE))
    except (OSError, json.JSONDecodeError, ValueError, RuntimeError):
        raise ArtifactValidationError("One or more artifacts are invalid.") from None

    metadata_ids = _metadata_ids(metadata)
    if (
        len(metadata_ids) != vector_count
        or metadata_ids != sorted(metadata_ids)
        or not isinstance(embeddings, np.ndarray)
        or embeddings.shape != (vector_count, VECTOR_DIMENSION)
        or embeddings.dtype != np.float32
        or not np.isfinite(embeddings).all()
    ):
        raise ArtifactValidationError("Artifact counts or embedding matrix are invalid.")

    norms = np.linalg.norm(embeddings.astype(np.float64), axis=1)
    if not np.isfinite(norms).all() or np.any(norms == 0) or not np.allclose(
        norms,
        1.0,
        rtol=1e-5,
        atol=1e-6,
    ):
        raise ArtifactValidationError("Stored embeddings are not valid L2 vectors.")

    if (
        not isinstance(index, faiss.IndexIDMap2)
        or index.d != VECTOR_DIMENSION
        or index.metric_type != faiss.METRIC_INNER_PRODUCT
        or index.ntotal != vector_count
    ):
        raise ArtifactValidationError("FAISS index does not match the manifest.")

    index_ids = faiss.vector_to_array(index.id_map).astype(np.int64, copy=False)
    if not np.array_equal(index_ids, np.asarray(metadata_ids, dtype=np.int64)):
        raise ArtifactValidationError("FAISS IDs do not match metadata IDs and order.")

    if expected_ids is not None and metadata_ids != sorted(expected_ids):
        raise ArtifactValidationError("Artifact IDs do not match the expected snapshot IDs.")

    id_checksum = _sha256_bytes(
        json.dumps(metadata_ids, separators=(",", ":")).encode("utf-8")
    )
    if manifest.get("ids_sha256") != id_checksum:
        raise ArtifactValidationError("Manifest ID checksum is invalid.")

    source_checksum = manifest.get("source_snapshot_sha256")
    if not isinstance(source_checksum, str) or not re.fullmatch(r"[0-9a-f]{64}", source_checksum):
        raise ArtifactValidationError("Manifest source snapshot checksum is invalid.")

    try:
        indexed_vectors = index.index.reconstruct_n(0, index.ntotal)
    except (AttributeError, RuntimeError):
        raise ArtifactValidationError("FAISS vectors could not be reconstructed.") from None
    if not np.allclose(indexed_vectors, embeddings, rtol=1e-6, atol=1e-7):
        raise ArtifactValidationError("FAISS vectors do not match embedding rows.")

    return manifest


def build_staging_index(
    snapshot_path: Path,
    output_dir: Path,
    embedder: Callable[[str], Sequence[float] | np.ndarray],
) -> dict[str, Any]:
    output_dir = _assert_output_outside_active_index(Path(output_dir))
    if output_dir.exists():
        raise IndexBuildError("Build output directory already exists.")
    if not callable(embedder):
        raise TypeError("An embedding provider must be supplied.")

    try:
        snapshot_bytes = Path(snapshot_path).read_bytes()
        snapshot = json.loads(snapshot_bytes.decode("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        raise InvalidBookDataError("Book snapshot is missing or invalid.") from None
    if not isinstance(snapshot, dict):
        raise InvalidBookDataError("Book snapshot must be an object.")

    books = _normalize_books(snapshot.get("books"))
    ids = [book["id"] for book in books]
    documents = [build_document(book) for book in books]

    vectors: list[np.ndarray] = []
    for book, document in zip(books, documents):
        try:
            provider_values = embedder(document)
        except EmbeddingProviderError as error:
            raise EmbeddingProviderError(
                f"Embedding failed for book ID {book['id']}."
            ) from error
        vectors.append(validate_embedding(provider_values))

    matrix = np.ascontiguousarray(np.stack(vectors), dtype=np.float32)
    output_dir.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(
        prefix=f".{output_dir.name}.build-",
        dir=output_dir.parent,
    ) as temporary_directory:
        staging_dir = Path(temporary_directory)
        metadata_path = staging_dir / METADATA_FILE
        embeddings_path = staging_dir / EMBEDDINGS_FILE
        index_path = staging_dir / INDEX_FILE

        metadata_path.write_text(
            json.dumps(books, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        np.save(embeddings_path, matrix, allow_pickle=False)

        index = faiss.IndexIDMap2(faiss.IndexFlatIP(VECTOR_DIMENSION))
        index.add_with_ids(matrix, np.asarray(ids, dtype=np.int64))
        faiss.write_index(index, str(index_path))

        files = {filename: _sha256_file(staging_dir / filename) for filename in ARTIFACT_FILES}
        manifest = {
            "schema_version": 1,
            "build_id": str(uuid.uuid4()),
            "created_at": datetime.now(timezone.utc).isoformat(),
            "source_snapshot_sha256": _sha256_bytes(snapshot_bytes),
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
            "ids_sha256": _sha256_bytes(
                json.dumps(ids, separators=(",", ":")).encode("utf-8")
            ),
            "files": files,
        }
        (staging_dir / "manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

        validate_artifacts(staging_dir, expected_ids=ids)
        staging_dir.rename(output_dir)

    return validate_artifacts(output_dir, expected_ids=ids)


def _checkpoint_vector(row: sqlite3.Row, document_sha256: str) -> np.ndarray:
    if row["document_sha256"] != document_sha256:
        raise IndexBuildError(f"Checkpoint document fingerprint changed for book ID {row['book_id']}.")
    vector_bytes = row["vector"]
    if not isinstance(vector_bytes, bytes) or row["vector_sha256"] != _sha256_bytes(vector_bytes):
        raise IndexBuildError(f"Checkpoint vector checksum is invalid for book ID {row['book_id']}.")
    try:
        vector = np.frombuffer(vector_bytes, dtype="<f4").copy()
    except (TypeError, ValueError):
        raise IndexBuildError(f"Checkpoint vector is invalid for book ID {row['book_id']}.") from None
    normalized = validate_embedding(vector)
    if not np.allclose(normalized, vector, rtol=1e-6, atol=1e-7):
        raise IndexBuildError(f"Checkpoint vector is not normalized for book ID {row['book_id']}.")
    return vector


def _atomic_write(path: Path, content: bytes) -> None:
    temporary_path = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with temporary_path.open("xb") as temporary_file:
            temporary_file.write(content)
            temporary_file.flush()
            os.fsync(temporary_file.fileno())
        os.replace(temporary_path, path)
    except OSError:
        try:
            temporary_path.unlink()
        except FileNotFoundError:
            pass
        raise


def generate_embedding_checkpoint(
    snapshot_path: Path,
    checkpoint_dir: Path,
    embedder: Callable[[str], Sequence[float] | np.ndarray],
    *,
    max_attempts: int = 3,
    base_retry_delay: float = 1.0,
    max_retry_delay: float = 8.0,
    request_interval: float = 1.0,
    sleeper: Callable[[float], None] = time.sleep,
    progress_callback: Callable[[int, int, int], None] | None = None,
) -> dict[str, Any]:
    checkpoint_dir = _assert_output_outside_active_index(Path(checkpoint_dir))
    if not callable(embedder):
        raise TypeError("An embedding provider must be supplied.")
    if max_attempts < 1 or base_retry_delay < 0 or max_retry_delay < 0 or request_interval < 0:
        raise ValueError("Retry and request interval settings must be non-negative.")

    try:
        snapshot_bytes = Path(snapshot_path).read_bytes()
        snapshot = json.loads(snapshot_bytes.decode("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        raise InvalidBookDataError("Book snapshot is missing or invalid.") from None
    if not isinstance(snapshot, dict):
        raise InvalidBookDataError("Book snapshot must be an object.")

    books = _normalize_books(snapshot.get("books"))
    ids = [book["id"] for book in books]
    documents = {book["id"]: build_document(book) for book in books}
    document_hashes = {
        book_id: _sha256_bytes(document.encode("utf-8"))
        for book_id, document in documents.items()
    }
    snapshot_sha256 = _sha256_bytes(snapshot_bytes)
    ids_sha256 = _sha256_bytes(json.dumps(ids, separators=(",", ":")).encode("utf-8"))
    fingerprint = {
        "snapshot_sha256": snapshot_sha256,
        "model": MODEL_NAME,
        "dimension": str(VECTOR_DIMENSION),
        "document_format_version": DOCUMENT_FORMAT_VERSION,
        "ids_sha256": ids_sha256,
    }

    checkpoint_dir.mkdir(parents=True, exist_ok=True)
    database_path = checkpoint_dir / "embedding_checkpoint.sqlite3"
    lock_path = checkpoint_dir / "embedding_checkpoint.lock"
    embeddings_path = checkpoint_dir / EMBEDDINGS_FILE
    manifest_path = checkpoint_dir / "embedding_manifest.json"
    if not database_path.exists() and (embeddings_path.exists() or manifest_path.exists()):
        raise IndexBuildError("Embedding artifacts exist without their checkpoint database.")
    allowed_files = {
        database_path.name,
        database_path.name + "-journal",
        lock_path.name,
        embeddings_path.name,
        manifest_path.name,
    }
    unexpected_files = {
        item.name for item in checkpoint_dir.iterdir()
        if item.name not in allowed_files
    }
    if unexpected_files:
        raise IndexBuildError("Checkpoint directory contains unexpected files.")

    try:
        lock_descriptor = os.open(
            lock_path,
            os.O_CREAT | os.O_EXCL | os.O_WRONLY,
        )
    except FileExistsError:
        raise IndexBuildError("Embedding checkpoint is locked by another or interrupted run.") from None

    connection: sqlite3.Connection | None = None
    try:
        os.write(lock_descriptor, f"{os.getpid()}\n".encode("ascii"))
        os.close(lock_descriptor)
        lock_descriptor = -1

        connection = sqlite3.connect(database_path, timeout=30)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA synchronous = FULL")
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS checkpoint_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS embedding_rows (
                book_id INTEGER PRIMARY KEY,
                document_sha256 TEXT NOT NULL,
                status TEXT NOT NULL CHECK (
                    status IN ('pending', 'in_flight', 'complete', 'failed', 'unknown')
                ),
                attempts INTEGER NOT NULL DEFAULT 0,
                vector BLOB,
                vector_sha256 TEXT
            )
            """
        )

        connection.execute("BEGIN IMMEDIATE")
        current_meta = {
            row["key"]: row["value"]
            for row in connection.execute("SELECT key, value FROM checkpoint_meta")
        }
        stored_build_id = current_meta.get("build_id")
        stored_created_at = current_meta.get("created_at")
        if current_meta:
            for key, value in fingerprint.items():
                if current_meta.get(key) != value:
                    raise IndexBuildError(
                        f"Embedding checkpoint does not match the current snapshot ({key})."
                    )
            if not stored_build_id or not stored_created_at:
                raise IndexBuildError("Embedding checkpoint metadata is incomplete.")
        else:
            stored_build_id = str(uuid.uuid4())
            stored_created_at = datetime.now(timezone.utc).isoformat()
            metadata = {
                **fingerprint,
                "build_id": stored_build_id,
                "created_at": stored_created_at,
            }
            connection.executemany(
                "INSERT INTO checkpoint_meta (key, value) VALUES (?, ?)",
                metadata.items(),
            )
            connection.executemany(
                """
                INSERT INTO embedding_rows (book_id, document_sha256, status)
                VALUES (?, ?, 'pending')
                """,
                [(book_id, document_hashes[book_id]) for book_id in ids],
            )

        rows = {
            row["book_id"]: row
            for row in connection.execute(
                "SELECT book_id, document_sha256, status, attempts, vector, vector_sha256 "
                "FROM embedding_rows ORDER BY book_id"
            )
        }
        if set(rows) != set(ids):
            raise IndexBuildError("Embedding checkpoint IDs do not match the snapshot.")
        for book_id, row in rows.items():
            if row["document_sha256"] != document_hashes[book_id]:
                raise IndexBuildError(
                    f"Embedding checkpoint document fingerprint changed for book ID {book_id}."
                )
            if row["status"] in {"in_flight", "failed", "unknown"}:
                raise IndexBuildError(
                    f"Book ID {book_id} has checkpoint status '{row['status']}'; "
                    "manual review is required before retrying."
                )
            if row["status"] == "complete":
                _checkpoint_vector(row, document_hashes[book_id])
            elif row["vector"] is not None or row["vector_sha256"] is not None:
                raise IndexBuildError(
                    f"Incomplete checkpoint row contains vector data for book ID {book_id}."
                )
        if (embeddings_path.exists() or manifest_path.exists()) and any(
            row["status"] != "complete" for row in rows.values()
        ):
            raise IndexBuildError(
                "Final embedding artifacts exist while the checkpoint is incomplete."
            )
        connection.commit()

        for position, book_id in enumerate(ids):
            row = connection.execute(
                "SELECT book_id, document_sha256, status, attempts, vector, vector_sha256 "
                "FROM embedding_rows WHERE book_id = ?",
                (book_id,),
            ).fetchone()
            if row["status"] == "complete":
                continue

            while True:
                attempts = row["attempts"] + 1
                if attempts > max_attempts:
                    raise IndexBuildError(
                        f"Retry budget is exhausted for book ID {book_id}."
                    )
                connection.execute("BEGIN IMMEDIATE")
                connection.execute(
                    "UPDATE embedding_rows SET status = 'in_flight', attempts = ? "
                    "WHERE book_id = ?",
                    (attempts, book_id),
                )
                connection.commit()

                try:
                    provider_values = embedder(documents[book_id])
                    vector = validate_embedding(provider_values)
                except TransientEmbeddingProviderError as error:
                    status = "pending" if attempts < max_attempts else "failed"
                    connection.execute("BEGIN IMMEDIATE")
                    connection.execute(
                        "UPDATE embedding_rows SET status = ? WHERE book_id = ?",
                        (status, book_id),
                    )
                    connection.commit()
                    if attempts >= max_attempts:
                        raise EmbeddingProviderError(
                            f"Retry budget exhausted for book ID {book_id}."
                        ) from error

                    delay = min(
                        base_retry_delay * (2 ** (attempts - 1)),
                        max_retry_delay,
                    )
                    if error.retry_after is not None:
                        if error.retry_after > max_retry_delay:
                            raise EmbeddingProviderError(
                                f"Retry-After exceeds the configured limit for book ID {book_id}."
                            ) from error
                        delay = max(delay, error.retry_after)
                    sleeper(delay + random.uniform(0.0, 0.25))
                    row = connection.execute(
                        "SELECT book_id, document_sha256, status, attempts, vector, vector_sha256 "
                        "FROM embedding_rows WHERE book_id = ?",
                        (book_id,),
                    ).fetchone()
                    continue
                except EmbeddingOutcomeUnknownError as error:
                    connection.execute("BEGIN IMMEDIATE")
                    connection.execute(
                        "UPDATE embedding_rows SET status = 'unknown' WHERE book_id = ?",
                        (book_id,),
                    )
                    connection.commit()
                    raise EmbeddingOutcomeUnknownError(
                        f"Request outcome is unknown for book ID {book_id}; automatic retry stopped."
                    ) from error
                except (EmbeddingProviderError, InvalidEmbeddingError) as error:
                    connection.execute("BEGIN IMMEDIATE")
                    connection.execute(
                        "UPDATE embedding_rows SET status = 'failed' WHERE book_id = ?",
                        (book_id,),
                    )
                    connection.commit()
                    raise IndexBuildError(
                        f"Embedding failed for book ID {book_id} ({type(error).__name__})."
                    ) from error

                vector_bytes = np.asarray(vector, dtype="<f4").tobytes(order="C")
                connection.execute("BEGIN IMMEDIATE")
                connection.execute(
                    """
                    UPDATE embedding_rows
                    SET status = 'complete', vector = ?, vector_sha256 = ?
                    WHERE book_id = ?
                    """,
                    (vector_bytes, _sha256_bytes(vector_bytes), book_id),
                )
                connection.commit()
                completed_count = connection.execute(
                    "SELECT COUNT(*) FROM embedding_rows WHERE status = 'complete'"
                ).fetchone()[0]
                if progress_callback:
                    progress_callback(completed_count, len(ids), book_id)
                if position < len(ids) - 1 and request_interval:
                    sleeper(request_interval)
                break

        complete_rows = connection.execute(
            "SELECT book_id, document_sha256, status, attempts, vector, vector_sha256 "
            "FROM embedding_rows WHERE status = 'complete' ORDER BY book_id"
        ).fetchall()
        if [row["book_id"] for row in complete_rows] != ids:
            raise IndexBuildError("Embedding checkpoint is missing one or more book IDs.")
        matrix = np.ascontiguousarray(
            np.stack(
                [
                    _checkpoint_vector(row, document_hashes[row["book_id"]])
                    for row in complete_rows
                ]
            ),
            dtype=np.float32,
        )

        buffer = io.BytesIO()
        np.save(buffer, matrix, allow_pickle=False)
        embedding_bytes = buffer.getvalue()
        embedding_sha256 = _sha256_bytes(embedding_bytes)
        if embeddings_path.exists():
            if _sha256_file(embeddings_path) != embedding_sha256:
                raise IndexBuildError("Existing checkpoint embedding artifact checksum differs.")
        else:
            _atomic_write(embeddings_path, embedding_bytes)

        manifest = {
            "schema_version": 1,
            "build_id": stored_build_id,
            "created_at": stored_created_at,
            "source_snapshot_sha256": snapshot_sha256,
            "model": MODEL_NAME,
            "dimension": VECTOR_DIMENSION,
            "document_format_version": DOCUMENT_FORMAT_VERSION,
            "vector_count": len(ids),
            "ids": ids,
            "ids_sha256": ids_sha256,
            "embeddings_file": EMBEDDINGS_FILE,
            "embeddings_sha256": embedding_sha256,
            "checkpoint_file": database_path.name,
        }
        manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        if manifest_path.exists():
            try:
                existing_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                raise IndexBuildError("Existing embedding manifest is invalid.") from None
            if existing_manifest != manifest:
                raise IndexBuildError("Existing embedding manifest does not match checkpoint.")
        else:
            _atomic_write(manifest_path, manifest_bytes)

        return manifest
    finally:
        if connection is not None:
            connection.close()
        if lock_descriptor >= 0:
            os.close(lock_descriptor)
        try:
            lock_path.unlink()
        except FileNotFoundError:
            pass


def validate_embedding_checkpoint(snapshot_path: Path, checkpoint_dir: Path) -> dict[str, Any]:
    checkpoint_dir = Path(checkpoint_dir)
    database_path = checkpoint_dir / "embedding_checkpoint.sqlite3"
    embeddings_path = checkpoint_dir / EMBEDDINGS_FILE
    manifest_path = checkpoint_dir / "embedding_manifest.json"
    try:
        snapshot_bytes = Path(snapshot_path).read_bytes()
        snapshot = json.loads(snapshot_bytes.decode("utf-8"))
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        embeddings = np.load(embeddings_path, allow_pickle=False)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError):
        raise ArtifactValidationError("Embedding checkpoint artifacts are missing or invalid.") from None
    if not isinstance(snapshot, dict) or not isinstance(manifest, dict):
        raise ArtifactValidationError("Embedding snapshot or manifest has an invalid shape.")

    books = _normalize_books(snapshot.get("books"))
    ids = [book["id"] for book in books]
    ids_sha256 = _sha256_bytes(json.dumps(ids, separators=(",", ":")).encode("utf-8"))
    expected_manifest = {
        "source_snapshot_sha256": _sha256_bytes(snapshot_bytes),
        "model": MODEL_NAME,
        "dimension": VECTOR_DIMENSION,
        "document_format_version": DOCUMENT_FORMAT_VERSION,
        "vector_count": len(ids),
        "ids": ids,
        "ids_sha256": ids_sha256,
        "embeddings_file": EMBEDDINGS_FILE,
        "embeddings_sha256": _sha256_file(embeddings_path),
    }
    if any(manifest.get(key) != value for key, value in expected_manifest.items()):
        raise ArtifactValidationError("Embedding manifest does not match the snapshot or artifacts.")
    if (
        not isinstance(embeddings, np.ndarray)
        or embeddings.shape != (len(ids), VECTOR_DIMENSION)
        or embeddings.dtype != np.float32
        or not np.isfinite(embeddings).all()
    ):
        raise ArtifactValidationError("Embedding matrix shape, dtype, or values are invalid.")
    norms = np.linalg.norm(embeddings.astype(np.float64), axis=1)
    if not np.allclose(norms, 1.0, rtol=1e-5, atol=1e-6):
        raise ArtifactValidationError("Embedding matrix contains non-normalized vectors.")

    if not database_path.is_file():
        raise ArtifactValidationError("Embedding checkpoint database is missing.")
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(database_path, timeout=30)
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            "SELECT book_id, document_sha256, status, vector, vector_sha256 "
            "FROM embedding_rows ORDER BY book_id"
        ).fetchall()
    except sqlite3.Error:
        raise ArtifactValidationError("Embedding checkpoint database is invalid.") from None
    finally:
        if connection is not None:
            connection.close()

    if [row["book_id"] for row in rows] != ids or any(
        row["status"] != "complete" for row in rows
    ):
        raise ArtifactValidationError("Embedding checkpoint IDs or statuses are inconsistent.")
    for book, row, matrix_vector in zip(books, rows, embeddings):
        document = build_document(book)
        vector = _checkpoint_vector(
            row,
            _sha256_bytes(document.encode("utf-8")),
        )
        if not np.array_equal(vector, matrix_vector):
            raise ArtifactValidationError(
                f"Embedding matrix does not match checkpoint for book ID {book['id']}."
            )
    return manifest
