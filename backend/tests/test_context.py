from contextlib import contextmanager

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

    builder.valid_values.cache_clear()
    monkeypatch.setattr(builder, 'engine', FakeEngine())

    first = builder.valid_values()
    second = builder.valid_values()

    assert first == second
    assert '2026-11-11' in first
    assert calls == len(builder.CATEGORICAL) + 1

    builder.valid_values.cache_clear()


def test_build_system_prompt_includes_schema_values_rules_and_extra(monkeypatch):
    builder.valid_values.cache_clear()
    builder.schema_info.cache_clear()
    monkeypatch.setattr(builder, 'valid_values', lambda: '- ref: 2026-11-11')
    monkeypatch.setattr(builder, 'schema_info', lambda: 'CREATE TABLE gold.fact_sales (...)')

    prompt = builder.build_system_prompt(extra='\n## RAG\nQ: test')

    assert 'CREATE TABLE gold.fact_sales' in prompt
    assert '- ref: 2026-11-11' in prompt
    assert '2026-11-11' in prompt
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
