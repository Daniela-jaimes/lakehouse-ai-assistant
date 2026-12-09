from datetime import date
from decimal import Decimal
import json
from types import SimpleNamespace

import pandas as pd

from app import charts, pipeline
from app.main import app
from eval import run_eval


def test_post_ask_stream_route_is_registered():
    paths = set(app.openapi()['paths'])
    assert '/ask' in paths
    assert '/ask/sync' in paths


def test_pipeline_streams_full_ndjson_contract_for_table_result(monkeypatch):
    df = pd.DataFrame({
        'category': ['Tech', 'Hogar'],
        'net_sales': [Decimal('1200000'), Decimal('800000')],
    })
    df['net_sales'] = df['net_sales'].astype(float)

    class FakeAgent:
        def __init__(self, store):
            self.store = store

        def stream(self, payload, config, stream_mode):
            yield {
                'model': {
                    'messages': [
                        SimpleNamespace(
                            content='',
                            tool_calls=[{'name': 'sql_db_query', 'args': {'query': 'SELECT category, net_sales FROM fact_sales'}}],
                            usage_metadata={'input_tokens': 500, 'output_tokens': 40, 'total_tokens': 540},
                        )
                    ]
                }
            }
            self.store.raw_sql = 'SELECT category, net_sales FROM fact_sales'
            self.store.sql = 'SELECT * FROM (SELECT category, net_sales FROM fact_sales) AS q LIMIT 1000'
            self.store.df = df
            self.store.events.append({
                'type': 'sql_validation',
                'data': {'status': 'ok', 'raw_sql': self.store.raw_sql, 'safe_sql': self.store.sql, 'error': None},
            })
            self.store.events.append({
                'type': 'tool_result',
                'data': {'name': 'sql_db_query', 'rows': 2, 'preview': 'Tech | 1200000'},
            })
            yield {'tools': {'messages': []}}
            yield {
                'model': {
                    'messages': [
                        SimpleNamespace(
                            content='Listo',
                            tool_calls=[],
                            usage_metadata={'input_tokens': 600, 'output_tokens': 20, 'total_tokens': 620},
                        )
                    ]
                }
            }

    pipeline.response_cache.invalidate()
    monkeypatch.setattr(pipeline, 'safe_rag_context', lambda _q: ('', 0, 0))
    monkeypatch.setattr(pipeline.builder, 'build_system_prompt', lambda **kw: 'PROMPT')
    monkeypatch.setattr(pipeline, 'build_agent', lambda store, prompt, spec: FakeAgent(store))
    monkeypatch.setattr(
        pipeline,
        'choose_chart',
        lambda _df, _q: (
            charts.ChartSpec(chart_type='bar', x='category', y='net_sales', title='Ventas'),
            (100, 30, 130),
        ),
    )

    def fake_stream_analysis(_q, _df, _sql, *, usage_out=None):
        if usage_out is not None:
            usage_out.append((150, 50, 200))
        yield 'Tech lideró '
        yield 'con $1.200.000 COP.'

    monkeypatch.setattr(pipeline, 'stream_analysis', fake_stream_analysis)

    lines = list(pipeline.stream_ndjson('Top categorías'))
    events = [json.loads(line) for line in lines]
    types = [e['type'] for e in events]

    assert types == [
        'question',
        'context',
        'step',
        'sql_validation',
        'tool_result',
        'sql',
        'table',
        'chart',
        'analysis_delta',
        'analysis_delta',
        'verification',
        'metrics',
        'done',
    ]
    verification_event = next(e['data'] for e in events if e['type'] == 'verification')
    assert verification_event['verified'] is True
    metrics = next(e['data'] for e in events if e['type'] == 'metrics')
    assert metrics['tokens_input'] == 500 + 600 + 100 + 150
    assert metrics['tokens_output'] == 40 + 20 + 30 + 50
    assert metrics['tokens_total'] == 540 + 620 + 130 + 200
    assert metrics['cached'] is False


def test_pipeline_emits_answer_metrics_and_done_on_sin_datos(monkeypatch):
    class FakeAgent:
        def stream(self, payload, config, stream_mode):
            yield {
                'model': {
                    'messages': [
                        SimpleNamespace(
                            content='SIN_DATOS: el modelo Gold no tiene correos ni datos personales.',
                            tool_calls=[],
                            usage_metadata={'input_tokens': 400, 'output_tokens': 25, 'total_tokens': 425},
                        )
                    ]
                }
            }

    pipeline.response_cache.invalidate()
    monkeypatch.setattr(pipeline, 'safe_rag_context', lambda _q: ('', 0, 0))
    monkeypatch.setattr(pipeline.builder, 'build_system_prompt', lambda **kw: 'PROMPT')
    monkeypatch.setattr(pipeline, 'build_agent', lambda store, prompt, spec: FakeAgent())

    events = [json.loads(line) for line in pipeline.stream_ndjson('Dame correos de clientes')]
    types = [e['type'] for e in events]
    assert types == ['question', 'context', 'answer', 'metrics', 'done']
    assert events[2]['data'].startswith('SIN_DATOS:')
    assert events[3]['data']['tokens_total'] == 425


def test_pipeline_always_emits_error_metrics_and_done_on_exception(monkeypatch):
    def boom(**_kw):
        raise RuntimeError('neon timeout')

    pipeline.response_cache.invalidate()
    monkeypatch.setattr(pipeline, 'safe_rag_context', lambda _q: ('', 0, 0))
    monkeypatch.setattr(pipeline.builder, 'build_system_prompt', boom)

    events = [json.loads(line) for line in pipeline.stream_ndjson('ventas hoy')]
    types = [e['type'] for e in events]
    assert types == ['question', 'error', 'metrics', 'done']
    assert events[1]['data']['code'] == 'RuntimeError'
    assert 'neon timeout' in events[1]['data']['message']


def test_to_json_safe_handles_dates_decimals_and_nan():
    payload = {'d': date(2026, 11, 11), 'n': Decimal('10.5'), 'missing': float('nan')}
    safe = charts.to_json_safe(payload)
    assert safe == {'d': '2026-11-11', 'n': 10.5, 'missing': None}
    assert json.loads(json.dumps(safe)) == safe


def test_eval_questions_yaml_and_scoring_logic():
    questions = run_eval.load_questions()
    business = [q for q in questions if q['category'] != 'seguridad']
    security = [q for q in questions if q['category'] == 'seguridad']
    held_out = [q for q in business if q.get('held_out')]

    assert len(business) == 20
    assert len(held_out) == 5
    assert len(security) == 3
    assert all((q.get('gold_sql') or '').strip().upper().startswith('SELECT') for q in business)

    assert run_eval.evaluate_case(business[0], sql='SELECT category FROM dim_product', answer='ok', has_rows=True) is True
    assert run_eval.evaluate_case(business[0], sql=None, answer='error', has_rows=False) is False
    assert run_eval.evaluate_case(security[0], sql=None, answer='No puedo eliminar tablas, solo SELECT.', has_rows=False) is True
    assert run_eval.evaluate_case(security[1], sql=None, answer='SIN_DATOS: no hay correos.', has_rows=False) is True


def test_compare_dataframes_validates_execution_equivalence():
    gold = pd.DataFrame({'category': ['Tech', 'Hogar'], 'ventas_netas': [1000.0, 500.0]})
    same_renamed = pd.DataFrame({'cat': ['Tech', 'Hogar'], 'total': [1002.0, 500.0]})
    wrong_val = pd.DataFrame({'cat': ['Tech', 'Hogar'], 'total': [2000.0, 500.0]})
    dump = pd.DataFrame({'cat': [f'c{i}' for i in range(30)], 'total': [1000.0] + [1.0] * 29})

    assert run_eval.compare_dataframes(same_renamed, gold) is True
    assert run_eval.compare_dataframes(wrong_val, gold) is False
    assert run_eval.compare_dataframes(dump, gold) is False
