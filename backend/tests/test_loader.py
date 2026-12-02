from types import SimpleNamespace

import pytest

from app import llm
from app.agent import loader, sql_agent
from app.context import builder
from eval import run_eval


@pytest.mark.parametrize('agent_name', ['sql_agent', 'chart_agent', 'analyst_agent'])
def test_all_agent_yamls_load_with_token_budget(agent_name):
    loader.load_agent_spec.cache_clear()
    spec = loader.load_agent_spec(agent_name)

    assert spec.name == agent_name
    assert spec.llm.max_tokens == 1024
    assert spec.llm.timeout == 15
    assert spec.llm.fallback_model == 'google_genai:gemini-3.8-flash'
    assert spec.system_prompt.strip()


def test_sql_agent_yaml_uses_single_tool_and_zero_sample_rows():
    loader.load_agent_spec.cache_clear()
    spec = loader.load_agent_spec('sql_agent')

    assert spec.database.db_schema == 'gold'
    assert spec.database.sample_rows == 0
    assert spec.tools == ['sql_db_query']
    assert '{schema}' in spec.system_prompt


def test_loader_interpolates_env_vars_and_defaults(monkeypatch, tmp_path):
    yaml_file = tmp_path / 'sample.yaml'
    yaml_file.write_text(
        'name: sample\n'
        'llm:\n'
        '  model: ${CUSTOM_TEST_MODEL:groq:openai/gpt-oss-120b}\n',
        encoding='utf-8',
    )

    monkeypatch.delenv('CUSTOM_TEST_MODEL', raising=False)
    loader.load_agent_spec.cache_clear()
    spec_default = loader.load_agent_spec('sample', path=yaml_file)
    assert spec_default.llm.model == 'groq:openai/gpt-oss-120b'

    monkeypatch.setenv('CUSTOM_TEST_MODEL', 'ollama:qwen2.5:7b')
    loader.load_agent_spec.cache_clear()
    spec_override = loader.load_agent_spec('sample', path=yaml_file)
    assert spec_override.llm.model == 'ollama:qwen2.5:7b'


def test_missing_agent_yaml_raises_file_not_found():
    with pytest.raises(FileNotFoundError):
        loader.load_agent_spec('does_not_exist')


def test_get_llm_and_build_llm_from_yaml(monkeypatch):
    captured = {}

    def fake_init(model, **kwargs):
        captured['model'] = model
        captured['kwargs'] = kwargs
        return 'fake-llm'

    monkeypatch.setattr(llm, 'init_chat_model', fake_init)
    spec = loader.load_agent_spec('sql_agent')

    assert llm.get_llm(spec, model='groq:openai/gpt-oss-120b') == 'fake-llm'
    assert captured['model'] == 'groq:openai/gpt-oss-120b'
    assert captured['kwargs']['max_tokens'] == 1024
    assert captured['kwargs']['request_timeout'] == 15
    assert captured['kwargs']['reasoning_effort'] == 'low'
    assert 'api_key' in captured['kwargs']

    captured.clear()
    llm.get_llm(spec, model='google_genai:gemini-3.8-flash')
    assert captured['kwargs']['timeout'] == 15
    assert captured['kwargs']['max_retries'] == 1
    assert 'google_api_key' in captured['kwargs']

    captured.clear()
    built_llm, chart_spec = loader.build_llm_from_yaml('chart_agent', model='ollama:qwen2.5:7b')
    assert built_llm == 'fake-llm'
    assert chart_spec.name == 'chart_agent'
    assert 'google_api_key' not in captured['kwargs']
    assert 'api_key' not in captured['kwargs']


def test_build_system_prompt_renders_from_yaml_spec(monkeypatch):
    spec = loader.load_agent_spec('sql_agent')
    monkeypatch.setattr(builder, 'schema_info', lambda: 'DDL_HERE')
    monkeypatch.setattr(builder, 'valid_values', lambda: 'VALUES_HERE')

    prompt = builder.build_system_prompt(extra='EXTRA_HERE', spec=spec)

    assert 'DDL_HERE' in prompt
    assert 'VALUES_HERE' in prompt
    assert 'EXTRA_HERE' in prompt
    assert 'SIN_DATOS:' in prompt


def test_extract_usage_and_run_agent_metrics(monkeypatch):
    messages = [
        SimpleNamespace(content='call tool', usage_metadata={'input_tokens': 600, 'output_tokens': 45, 'total_tokens': 645}),
        SimpleNamespace(content='tool result', usage_metadata=None),
        SimpleNamespace(content='Ventas totales: $1.000 COP', usage_metadata={'input_tokens': 700, 'output_tokens': 30, 'total_tokens': 730}),
    ]
    assert sql_agent.extract_usage(messages) == (1300, 75, 1375)

    class FakeAgent:
        def invoke(self, payload, config):
            return {'messages': messages}

    monkeypatch.setattr(sql_agent, 'build_system_prompt', lambda **kw: 'PROMPT')
    monkeypatch.setattr(sql_agent, 'build_agent', lambda store, prompt, spec: FakeAgent())

    store, answer, metrics = sql_agent.run_agent('ventas octubre')
    assert isinstance(store, sql_agent.ResultStore)
    assert 'Ventas totales' in answer
    assert metrics.tokens_input == 1300
    assert metrics.tokens_output == 75
    assert metrics.tokens_total == 1375
    assert metrics.elapsed_ms >= 0
    assert metrics.cached is False


def test_build_fallback_specs_chains_available_providers_including_second_google_key_and_ollama(monkeypatch):
    monkeypatch.setattr(llm.settings, 'llm_model', 'groq:openai/gpt-oss-120b')
    monkeypatch.setattr(llm.settings, 'groq_api_key', 'gsk_test')
    monkeypatch.setattr(llm.settings, 'active_google_key', 1)
    monkeypatch.setattr(llm.settings, 'google_api_key_1', 'gkey_1')
    monkeypatch.setattr(llm.settings, 'google_api_key_2', 'gkey_2')
    monkeypatch.setattr(llm.settings, 'ollama_model', 'ollama:qwen2.5:7b')

    spec = loader.load_agent_spec('sql_agent')
    chain = llm.build_fallback_specs(spec)

    assert chain == [
        ('google_genai:gemini-3.8-flash', 'gkey_1'),
        ('google_genai:gemini-3.8-flash', 'gkey_2'),
        ('ollama:qwen2.5:7b', None),
    ]


def test_benchmark_table_formats_markdown_summary():
    rows = [
        {'id': 'q01', 'held_out': False, 'ok': True, 'seconds': 1.5, 'tokens_total': 1200},
        {'id': 'q04', 'held_out': True, 'ok': True, 'seconds': 2.5, 'tokens_total': 1600},
    ]
    summary = run_eval.summarize_rows(rows, model='groq:openai/gpt-oss-120b', ablation='cag')
    md = run_eval.format_benchmark_table([summary])

    assert '`groq:openai/gpt-oss-120b`' in md
    assert '100.0 % (2/2)' in md
    assert '1400' in md
