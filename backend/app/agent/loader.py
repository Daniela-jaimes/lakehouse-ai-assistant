from functools import lru_cache
from pathlib import Path

import yaml
from pydantic import BaseModel, ConfigDict, Field


class LLMSpec(BaseModel):
    model: str = 'google_genai:gemini-2.5-flash'
    temperature: float = 0
    max_tokens: int = Field(default=1024, ge=64, le=8192)
    fallback_model: str | None = None


class DatabaseSpec(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    db_schema: str = Field(default='gold', alias='schema')
    sample_rows: int = Field(default=0, ge=0, le=5)
    tables: list[str] = Field(default_factory=list)


class ContextSpec(BaseModel):
    rules_file: str = 'rules.md'
    categorical: list[str] = Field(default_factory=list)


class AgentSpec(BaseModel):
    name: str
    description: str = ''
    llm: LLMSpec = Field(default_factory=LLMSpec)
    database: DatabaseSpec = Field(default_factory=DatabaseSpec)
    context: ContextSpec = Field(default_factory=ContextSpec)
    tools: list[str] = Field(default_factory=list)
    recursion_limit: int = Field(default=12, ge=1, le=50)
    system_prompt: str = ''


@lru_cache(maxsize=8)
def load_agent_spec(name: str = 'sql_agent', path: Path | None = None) -> AgentSpec:
    """Load and validate an agent YAML definition."""
    yaml_path = path or Path(__file__).with_name(f'{name}.yaml')
    if not yaml_path.exists():
        raise FileNotFoundError(f'Agent YAML not found: {yaml_path}')
    data = yaml.safe_load(yaml_path.read_text(encoding='utf-8')) or {}
    return AgentSpec.model_validate(data)
