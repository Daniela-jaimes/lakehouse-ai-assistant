import pytest

from app import llm
from app.agent.loader import load_agent_spec
from app.context import builder
from app.main import app


def test_loads_sql_agent_yaml_with_token_budget():
    load_agent_spec.cache_clear()
    spec = load_agent_spec('sql_agent')

    assert spec.name == 'sql_agent'
    assert spec.llm.max_tokens == 1024
    assert spec.database.db_schema == 'gold'
    assert spec.database.sample_rows == 0
    assert 'sql_db_query' in spec.tools
    assert '{schema}' in spec.system_prompt


def test_missing_agent_yaml_raises_file_not_found():
    with pytest.raises(FileNotFoundError):
        load_agent_spec('does_not_exist')


def test_get_llm_passes_max_tokens_and_provider_keys(monkeypatch):
    captured = {}

    def fake_init(model, **kwargs):
        captured['model'] = model
        captured['kwargs'] = kwargs
        return 'fake-llm'

    monkeypatch.setattr(llm, 'init_chat_model', fake_init)
    spec = load_agent_spec('sql_agent')

    assert llm.get_llm(spec, model='groq:openai/gpt-oss-120b') == 'fake-llm'
    assert captured['model'] == 'groq:openai/gpt-oss-120b'
    assert captured['kwargs']['max_tokens'] == 1024
    assert 'api_key' in captured['kwargs']

    captured.clear()
    llm.get_llm(spec, model='ollama:qwen2.5:7b')
    assert captured['model'] == 'ollama:qwen2.5:7b'
    assert 'google_api_key' not in captured['kwargs']
    assert 'api_key' not in captured['kwargs']


def test_build_system_prompt_renders_from_yaml_spec(monkeypatch):
    spec = load_agent_spec('sql_agent')
    monkeypatch.setattr(builder, 'schema_info', lambda: 'DDL_HERE')
    monkeypatch.setattr(builder, 'valid_values', lambda: 'VALUES_HERE')

    prompt = builder.build_system_prompt(extra='EXTRA_HERE', spec=spec)

    assert 'DDL_HERE' in prompt
    assert 'VALUES_HERE' in prompt
    assert 'EXTRA_HERE' in prompt
    assert 'SIN_DATOS:' in prompt


def test_fastapi_app_imports_and_registers_routes():
    paths = {route.path for route in app.routes}
    assert '/health' in paths
    assert '/ask/sync' in paths
