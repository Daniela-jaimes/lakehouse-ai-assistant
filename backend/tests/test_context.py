from contextlib import contextmanager
from pathlib import Path

from app.context import builder, retriever


class _FakeResult:
    def __init__(self, values):
        self._values = values

    def scalars(self):
        return self

    def all(self):
        return self._values

    def scalar(self):
        return self._values


def test_valid_values_caches_database_queries(monkeypatch):
    calls = 0

    class FakeConn:
        def execute(self, query):
            nonlocal calls
            calls += 1
            if 'max(order_date)' in str(query):
                return _FakeResult('2026-11-11')
            return _FakeResult(['a', 'b'])

    class FakeEngine:
        @contextmanager
        def connect(self):
            yield FakeConn()

    builder.clear_context_cache()
    monkeypatch.setattr(builder, 'engine', FakeEngine())

    first = builder.valid_values()
    second = builder.valid_values()

    assert first == second
    assert '2026-11-11' in first
    assert calls == len(builder.CATEGORICAL) + 1
    builder.clear_context_cache()


def test_compact_schema_info_formats_one_line_per_table_and_caches(monkeypatch):
    calls = 0
    rows = [
        ('dim_date', 'date_key', 'integer'),
        ('dim_date', 'year', 'integer'),
        ('fact_sales', 'order_id', 'bigint'),
        ('fact_sales', 'net_amount', 'numeric'),
        ('ignored_table', 'x', 'text'),
    ]

    class FakeConn:
        def execute(self, query):
            nonlocal calls
            calls += 1
            return _FakeResult(rows)

    class FakeEngine:
        @contextmanager
        def connect(self):
            yield FakeConn()

    builder.clear_context_cache()
    monkeypatch.setattr(builder, 'engine', FakeEngine())

    first = builder.schema_info()
    second = builder.schema_info()

    assert first == second
    assert calls == 1
    assert first.splitlines() == [
        'gold.fact_sales(order_id bigint, net_amount numeric)',
        'gold.dim_date(date_key integer, year integer)',
    ]
    assert 'ignored_table' not in first
    builder.clear_context_cache()


def test_warmup_and_clear_context_cache(monkeypatch):
    class FakeConn:
        def execute(self, query):
            q = str(query)
            if 'information_schema' in q:
                return _FakeResult([('fact_sales', 'order_id', 'bigint')])
            if 'max(order_date)' in q:
                return _FakeResult('2026-11-11')
            return _FakeResult(['x'])

    class FakeEngine:
        @contextmanager
        def connect(self):
            yield FakeConn()

    builder.clear_context_cache()
    monkeypatch.setattr(builder, 'engine', FakeEngine())

    builder.warmup_context()
    assert builder.schema_info.cache_info().currsize == 1
    assert builder.valid_values.cache_info().currsize == 1

    builder.clear_context_cache()
    assert builder.schema_info.cache_info().currsize == 0
    assert builder.valid_values.cache_info().currsize == 0


def test_rules_md_stays_compact_and_keeps_core_facts():
    rules = Path(builder.__file__).with_name('rules.md').read_text(encoding='utf-8')
    assert len(rules) < 1100
    for must_have in ('2026-11-11', '20%', 'COP', 'agg_sales_dept_age_quarter', 'order_status'):
        assert must_have in rules


def test_build_system_prompt_includes_schema_values_rules_and_extra(monkeypatch):
    builder.clear_context_cache()
    monkeypatch.setattr(builder, 'valid_values', lambda: '- ref: 2026-11-11')
    monkeypatch.setattr(builder, 'schema_info', lambda: 'gold.fact_sales(order_id bigint)')

    prompt = builder.build_system_prompt(extra='\n## RAG\nQ: test')

    assert 'gold.fact_sales(order_id bigint)' in prompt
    assert '- ref: 2026-11-11' in prompt
    assert '## RAG' in prompt


def test_retriever_model_is_lazy_on_import():
    assert retriever.get_embedding_model.cache_info().currsize == 0


def test_rag_context_formats_and_skips_empty_sections(monkeypatch):
    def fake_retrieve(question, kind, k):
        if kind == 'example':
            return [('Total pedidos', 'SELECT COUNT(DISTINCT order_id) FROM gold.fact_sales')]
        return [('ventas', 'SUM(net_amount)')]

    monkeypatch.setattr(retriever, 'retrieve', fake_retrieve)
    text_out = retriever.rag_context('ventas')
    assert '## Similar solved questions' in text_out
    assert 'Q: Total pedidos' in text_out
    assert '## Glossary' in text_out
    assert '- ventas: SUM(net_amount)' in text_out

    monkeypatch.setattr(retriever, 'retrieve', lambda q, kind, k: [])
    assert retriever.rag_context('nada') == ''
