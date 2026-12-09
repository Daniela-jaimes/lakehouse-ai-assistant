from decimal import Decimal
from types import SimpleNamespace

import pandas as pd

from app import analyst


def test_format_cop_handles_integers_and_decimals():
    assert analyst.format_cop(12450300) == '$12.450.300 COP'
    assert analyst.format_cop(Decimal('1250.5')) == '$1.250,50 COP'


def test_summarize_df_caps_preview_at_20_rows_and_includes_stats():
    df = pd.DataFrame({
        'category': [f'Cat {i}' for i in range(35)],
        'net_sales': [i * 1000 for i in range(35)],
    })
    summary = analyst.summarize_df(df, max_rows=20)
    assert 'Filas totales: 35' in summary
    assert 'Primeras 20 filas:' in summary
    assert 'Cat 0' in summary
    assert 'Cat 19' in summary
    assert 'Cat 34' not in summary


def test_summarize_df_does_not_sum_id_or_key_columns():
    df = pd.DataFrame({
        'order_id': [1001, 1002],
        'customer_key': [9000000000000000001, 9000000000000000002],
        'net_amount': [10000.0, 20000.0],
    })
    summary = analyst.summarize_df(df)
    assert 'order_id: 2 valores distintos' in summary
    assert 'customer_key: 2 valores distintos' in summary
    assert 'net_amount: suma=30,000.00' in summary


def test_summarize_df_avoids_scientific_notation_for_large_cop_amounts():
    df = pd.DataFrame({'month': [12], 'net_sales': [55985274600.0]})
    summary = analyst.summarize_df(df)
    assert '55,985,274,600.00' in summary
    assert 'e+10' not in summary.lower()


def test_stream_analysis_yields_deltas_and_collects_usage(monkeypatch):
    df = pd.DataFrame({'category': ['Tech'], 'net_sales': [500000]})

    class FakeLLM:
        def stream(self, _messages):
            yield SimpleNamespace(content='En octubre ', usage_metadata=None)
            yield SimpleNamespace(
                content='se vendieron $500.000 COP.',
                usage_metadata={'input_tokens': 200, 'output_tokens': 25, 'total_tokens': 225},
            )

    spec = SimpleNamespace(system_prompt='Eres un analista en español.')
    monkeypatch.setattr(analyst, 'build_llm_from_yaml', lambda _name, **_kw: (FakeLLM(), spec))

    usage: list[tuple[int, int, int]] = []
    chunks = list(analyst.stream_analysis('ventas', df, 'SELECT 1', usage_out=usage))

    assert ''.join(chunks) == 'En octubre se vendieron $500.000 COP.'
    assert usage == [(200, 25, 225)]


def test_stream_analysis_falls_back_gracefully_on_llm_error(monkeypatch):
    df = pd.DataFrame({'category': ['Tech'], 'net_sales': [500000]})

    def boom(_name, **_kw):
        raise RuntimeError('provider down')

    monkeypatch.setattr(analyst, 'build_llm_from_yaml', boom)
    text = ''.join(analyst.stream_analysis('ventas', df, 'SELECT 1'))
    assert 'resumen exacto' in text
    assert 'Tech' in text


def test_verify_analysis_numbers_confirms_grounded_cop_and_percentages():
    df = pd.DataFrame({
        'category': ['Bebidas', 'Snacks'],
        'net_sales': [1_200_000.0, 800_000.0],
    })
    text = (
        '1. Bebidas lidera con $1.200.000 COP ($1,2 M), equivalentes al 60,0% del total '
        '(muestra 20%).'
    )
    res = analyst.verify_analysis_numbers(text, df)
    assert res['verified'] is True
    assert res['checked'] >= 3
    assert res['matched'] == res['checked']


def test_verify_analysis_numbers_flags_invented_figure():
    df = pd.DataFrame({'category': ['Bebidas'], 'net_sales': [1_200_000.0]})
    res = analyst.verify_analysis_numbers('Las ventas fueron $999.000.000 COP.', df)
    assert res['verified'] is False
    assert res['checked'] == 1
    assert res['matched'] == 0
