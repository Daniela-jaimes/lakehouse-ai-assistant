from functools import lru_cache
import os
from pathlib import Path
import re

import yaml
from pydantic import BaseModel, ConfigDict, Field

_ENV_PATTERN = re.compile(r'\$\{([A-Za-z_][A-Za-z0-9_]*)(?::([^}]*))?\}')


def _interpolate_env(raw: str) -> str:
    """Replace ${VAR:default} placeholders using process environment."""
    def replace(match: re.Match) -> str:
        name, default = match.group(1), match.group(2)
        value = os.environ.get(name)
        if value:
            return value
        return default if default is not None else ''

    return _ENV_PATTERN.sub(replace, raw)


class LLMSpec(BaseModel):
    model: str = 'groq:openai/gpt-oss-120b'
    temperature: float = 0
    max_tokens: int = Field(default=1024, ge=64, le=8192)
    timeout: float = Field(default=15.0, ge=3.0, le=120.0)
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
    """Load, interpolate ${VAR:default}, and validate an agent YAML definition."""
    yaml_path = path or Path(__file__).with_name(f'{name}.yaml')
    if not yaml_path.exists():
        raise FileNotFoundError(f'Agent YAML not found: {yaml_path}')
    raw = _interpolate_env(yaml_path.read_text(encoding='utf-8'))
    data = yaml.safe_load(raw) or {}
    return AgentSpec.model_validate(data)


def build_llm_from_yaml(name: str, *, with_fallbacks: bool = False, **overrides):
    """Load an agent YAML and return (llm, spec)."""
    from app.llm import get_llm, get_llm_with_fallbacks

    spec = load_agent_spec(name)
    builder_fn = get_llm_with_fallbacks if with_fallbacks else get_llm
    return builder_fn(spec, **overrides), spec
