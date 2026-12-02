from datetime import date
from decimal import Decimal
import json

import pandas as pd

from app import charts


def test_heuristic_chart_picks_line_for_time_series():
    df = pd.DataFrame({
        'month': ['2026-08', '2026-09', '2026-10'],
        'net_sales': [100.0, 150.0, 200.0],
    })
    spec = charts.heuristic_chart(df, 'Ventas mes a mes')
    assert spec.chart_type == 'line'
    assert spec.x == 'month'
    assert spec.y == 'net_sales'


def test_heuristic_chart_picks_bar_pie_and_none():
    df_cat = pd.DataFrame({'category': ['A', 'B', 'C'], 'sales': [30, 20, 10]})
    assert charts.heuristic_chart(df_cat, 'Top categorías').chart_type == 'bar'
    assert charts.heuristic_chart(df_cat, 'Participación por categoría').chart_type == 'pie'

    df_one = pd.DataFrame({'total': [1234]})
    assert charts.heuristic_chart(df_one, 'Total').chart_type == 'none'


def test_choose_chart_validates_llm_columns_and_falls_back(monkeypatch):
    df = pd.DataFrame({'category': ['Tech', 'Hogar'], 'sales': [500, 300]})

    class FakeStructured:
        def invoke(self, _msgs):
            return {
                'parsed': charts.ChartSpec(chart_type='bar', x='columna_falsa', y='sales', title='Bad'),
                'raw': type('M', (), {'usage_metadata': {'input_tokens': 100, 'output_tokens': 20, 'total_tokens': 120}})(),
            }

    class FakeLLM:
        def with_structured_output(self, *_a, **_kw):
            return FakeStructured()

    spec_cfg = type('S', (), {'system_prompt': 'prompt'})()
    monkeypatch.setattr(charts, 'build_llm_from_yaml', lambda _name: (FakeLLM(), spec_cfg))

    chosen, tokens = charts.choose_chart(df, 'Ventas por categoría')
    assert chosen.chart_type == 'bar'
    assert chosen.x == 'category'
    assert chosen.y == 'sales'
    assert tokens == (100, 20, 120)


def test_build_figure_produces_json_safe_plotly_dict():
    df = pd.DataFrame({
        'order_date': [date(2026, 10, 1), date(2026, 10, 2)],
        'net_amount': [Decimal('1200.50'), Decimal('2500.00')],
    })
    df['net_amount'] = df['net_amount'].astype(float)
    spec = charts.ChartSpec(chart_type='line', x='order_date', y='net_amount', title='Ventas')

    fig = charts.build_figure(df, spec)
    assert fig is not None
    assert fig['data'][0]['type'] == 'scatter'
    assert 'template' not in fig['layout']
    serialized = json.dumps(fig)
    assert '2026-10-01' in serialized


def test_charts_ignore_id_columns_and_wide_raw_dumps():
    df_ids = pd.DataFrame({
        'order_item_id': [1, 2],
        'order_date': ['2026-10-01', '2026-10-02'],
        'net_amount': [100.0, 200.0],
    })
    spec = charts.heuristic_chart(df_ids, 'Ventas por fecha')
    assert spec.y == 'net_amount'

    df_wide = pd.DataFrame({f'col_{i}': [1, 2] for i in range(8)})
    assert charts.heuristic_chart(df_wide, 'Dame todas las filas').chart_type == 'none'
    assert charts.choose_chart(df_wide, 'Dame todas las filas') == (charts.ChartSpec(chart_type='none'), (0, 0, 0))


def test_build_figure_combines_year_and_month_into_chronological_labels():
    df = pd.DataFrame({
        'year': [2025, 2026, 2026],
        'month': [12, 1, 2],
        'net_sales': [55985274600.0, 57819982540.0, 51845635375.0],
    })
    spec = charts.ChartSpec(chart_type='line', x='month', y='net_sales', title='Evolución')
    fig = charts.build_figure(df, spec)
    assert fig['data'][0]['x'] == ['2025-12', '2026-01', '2026-02']
