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
