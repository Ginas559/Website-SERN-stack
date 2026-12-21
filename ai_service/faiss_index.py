import json
from pathlib import Path

import faiss
import numpy as np

from .config import MODEL_NAME, VECTOR_DIMENSION


class IndexLoadError(Exception):
    pass


class BookFaissIndex:
    def __init__(self, index: faiss.Index, indexed_books: int) -> None:
        self._index = index
        self.indexed_books = indexed_books

    @classmethod
    def load(cls, data_dir: Path) -> "BookFaissIndex":
        manifest_path = data_dir / "manifest.json"
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            raise IndexLoadError("FAISS manifest is missing or invalid.") from None

        if not isinstance(manifest, dict):
            raise IndexLoadError("FAISS manifest is incompatible.")

        expected_manifest = {
            "model": MODEL_NAME,
            "dimension": VECTOR_DIMENSION,
            "metric": "inner_product",
            "normalization": "l2",
            "index_type": "IndexIDMap2(IndexFlatIP)",
            "index_file": "books.index",
        }
        if any(manifest.get(key) != value for key, value in expected_manifest.items()):
            raise IndexLoadError("FAISS manifest is incompatible.")

        vector_count = manifest.get("vector_count")
        if type(vector_count) is not int or vector_count <= 0:
            raise IndexLoadError("FAISS manifest vector count is invalid.")

        index_path = data_dir / "books.index"
        try:
            index = faiss.read_index(str(index_path))
        except (OSError, RuntimeError):
            raise IndexLoadError("FAISS index is missing or invalid.") from None

        if (
            not isinstance(index, faiss.IndexIDMap2)
            or index.d != VECTOR_DIMENSION
            or index.metric_type != faiss.METRIC_INNER_PRODUCT
            or index.ntotal != vector_count
        ):
            raise IndexLoadError("FAISS index does not match its manifest.")

        ids = faiss.vector_to_array(index.id_map)
        if (
            ids.size != index.ntotal
            or np.any(ids <= 0)
            or np.unique(ids).size != ids.size
        ):
            raise IndexLoadError("FAISS book ID mapping is invalid.")

        return cls(index=index, indexed_books=index.ntotal)

    def search(self, vector: np.ndarray, top_k: int) -> list[dict[str, int | float]]:
        query_vector = np.asarray(vector, dtype=np.float32)
        if query_vector.shape != (VECTOR_DIMENSION,) or not np.isfinite(query_vector).all():
            raise ValueError("Query embedding has an invalid shape or values.")

        norm = float(np.linalg.norm(query_vector))
        if not np.isfinite(norm) or norm == 0:
            raise ValueError("Query embedding has zero norm.")

        normalized_vector = (query_vector / norm).reshape(1, VECTOR_DIMENSION)
        scores, book_ids = self._index.search(
            np.ascontiguousarray(normalized_vector, dtype=np.float32),
            min(top_k, self.indexed_books),
        )

        return [
            {"bookId": int(book_id), "score": float(score)}
            for score, book_id in zip(scores[0], book_ids[0])
            if book_id != -1
        ]
