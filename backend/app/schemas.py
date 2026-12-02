from typing import Any

from pydantic import BaseModel, Field, field_validator


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    bypass_cache: bool = False

    @field_validator('question', mode='before')
    @classmethod
    def normalize_whitespace(cls, value):
        return ' '.join(value.split()) if isinstance(value, str) else value


class Metrics(BaseModel):
    tokens_input: int = 0
    tokens_output: int = 0
    tokens_total: int = 0
    elapsed_ms: int = 0
    model: str = ''
    cached: bool = False


class AskSyncResponse(BaseModel):
    question: str
    sql: str | None = None
    raw_sql: str | None = None
    columns: list[str] = Field(default_factory=list)
    rows: list[dict[str, Any]] = Field(default_factory=list)
    answer: str
    metrics: Metrics = Field(default_factory=Metrics)
