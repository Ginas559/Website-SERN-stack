from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=1, max_length=2000)
    topK: int = Field(default=5, ge=1, le=20)

    @field_validator("query", mode="before")
    @classmethod
    def trim_query(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class SearchResult(BaseModel):
    bookId: int
    score: float


class SearchResponse(BaseModel):
    model: str
    dimension: int
    results: list[SearchResult]


class HealthResponse(BaseModel):
    status: str
    indexLoaded: bool
    model: str
    dimension: int
    indexedBooks: int


class IndexUpsertRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    book: dict[str, Any]


class IndexSyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    books: list[dict[str, Any]] = Field(min_length=1)
    prune: bool = False


class IndexMutationResponse(BaseModel):
    status: str
    indexedBooks: int
    buildId: str | None = None
    revision: int


class IndexSyncResponse(BaseModel):
    added: int
    updated: int
    unchanged: int
    removed: int
    errors: list[dict[str, Any]]
    indexedBooks: int
    buildId: str | None = None
    revision: int


class IndexStateResponse(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    model: str
    dimension: int
    buildId: str | None = None
    revision: int
    indexedBooks: int
    updatedAt: str | None = None
    writable: bool
    fingerprints: dict[int, str]
