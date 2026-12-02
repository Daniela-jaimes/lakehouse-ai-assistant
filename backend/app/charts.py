from datetime import date, datetime
from decimal import Decimal
import math
from typing import Any, Literal

import pandas as pd
import plotly.graph_objects as go
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel

from app.agent.loader import build_llm_from_yaml
from app.errors import record_error

_TIME_HINTS = ('date', 'fecha', 'month', 'mes', 'quarter', 'trimestre', 'year', 'anio', 'año', 'periodo')
_SHARE_HINTS = ('participacion', 'participación', 'porcentaje', 'proporcion', 'proporción', 'distribucion', 'distribución')


class ChartSpec(BaseModel):
    chart_type: Literal['bar', 'line', 'pie', 'scatter', 'none'] = 'none'
    x: str | None = None
    y: str | None = None
    title: str = ''
    x_label: str = ''
    y_label: str = ''


def to_json_safe(value: Any) -> Any:
    """Recursively convert pandas/numpy/Decimal/date values to strict JSON primitives."""
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (date, datetime, pd.Timestamp)):
        return value.isoformat()
    if isinstance(value, float):
        return None if (math.isnan(value) or math.isinf(value)) else value
    if hasattr(value, 'item') and callable(value.item):
        return to_json_safe(value.item())
    if isinstance(value, dict):
        return {str(k): to_json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_json_safe(v) for v in value]
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    return value


def _is_id_column(name: str) -> bool:
    low = str(name).lower()
    return low == 'id' or low.endswith(('_id', '_key'))


def heuristic_chart(df: pd.DataFrame | None, question: str = '') -> ChartSpec:
    """Deterministic fallback chart selector (0 tokens, 0ms)."""
    if df is None or len(df) < 2 or len(df.columns) < 2 or len(df.columns) > 6:
        return ChartSpec(chart_type='none')

    num_cols = [
        c for c in df.columns
        if pd.api.types.is_numeric_dtype(df[c]) and not _is_id_column(c)
    ]
    other_cols = [c for c in df.columns if c not in num_cols and not _is_id_column(c)]

    if not num_cols:
        return ChartSpec(chart_type='none')

    y_col = num_cols[0]
    if other_cols:
        x_col = other_cols[0]
        x_lower = str(x_col).lower()
        q_lower = question.lower()
        if any(hint in x_lower for hint in _TIME_HINTS) or pd.api.types.is_datetime64_any_dtype(df[x_col]):
            chart_type: Literal['bar', 'line', 'pie', 'scatter', 'none'] = 'line'
        elif len(df) <= 5 and any(hint in q_lower for hint in _SHARE_HINTS):
            chart_type = 'pie'
        else:
            chart_type = 'bar'
        return ChartSpec(
            chart_type=chart_type,
            x=str(x_col),
            y=str(y_col),
            title=question.strip()[:80] or f'{y_col} por {x_col}',
            x_label=str(x_col),
            y_label=str(y_col),
        )

    if len(num_cols) >= 2:
        return ChartSpec(
            chart_type='scatter',
            x=str(num_cols[0]),
            y=str(num_cols[1]),
            title=question.strip()[:80] or f'{num_cols[1]} vs {num_cols[0]}',
            x_label=str(num_cols[0]),
            y_label=str(num_cols[1]),
        )

    return ChartSpec(chart_type='none')


def _is_valid_spec(df: pd.DataFrame, spec: ChartSpec) -> bool:
    if spec.chart_type == 'none':
        return True
    if not spec.x or not spec.y:
        return False
    if spec.x not in df.columns or spec.y not in df.columns:
        return False
    if _is_id_column(spec.y):
        return False
    return bool(pd.api.types.is_numeric_dtype(df[spec.y]))


def choose_chart(df: pd.DataFrame | None, question: str) -> tuple[ChartSpec, tuple[int, int, int]]:
    """Select chart via chart_agent.yaml structured output, falling back to heuristic."""
    if df is None or len(df) < 2 or len(df.columns) < 2 or len(df.columns) > 6:
        return ChartSpec(chart_type='none'), (0, 0, 0)

    try:
        llm, spec_cfg = build_llm_from_yaml('chart_agent')
        structured = llm.with_structured_output(ChartSpec, include_raw=True)
        dtypes = ', '.join(f'{c} ({df[c].dtype})' for c in df.columns)
        sample = df.head(5).to_markdown(index=False)
        result = structured.invoke([
            SystemMessage(content=spec_cfg.system_prompt),
            HumanMessage(
                content=(
                    f'Pregunta: {question}\n'
                    f'Filas totales: {len(df)}\n'
                    f'Columnas: {dtypes}\n'
                    f'Muestra:\n{sample}'
                )
            ),
        ])
        raw_msg = result.get('raw') if isinstance(result, dict) else None
        usage = getattr(raw_msg, 'usage_metadata', None) if raw_msg is not None else None
        tokens = (
            int(usage.get('input_tokens') or 0),
            int(usage.get('output_tokens') or 0),
            int(usage.get('total_tokens') or 0),
        ) if isinstance(usage, dict) else (0, 0, 0)

        parsed = result.get('parsed') if isinstance(result, dict) else result
        if isinstance(parsed, ChartSpec) and _is_valid_spec(df, parsed):
            return parsed, tokens
        return heuristic_chart(df, question), tokens
    except Exception as error:
        record_error('chart_agent', error, question)
        return heuristic_chart(df, question), (0, 0, 0)


def build_figure(df: pd.DataFrame | None, spec: ChartSpec) -> dict | None:
    """Build a JSON-safe Plotly basic figure dict from a validated ChartSpec."""
    if df is None or spec.chart_type == 'none' or not _is_valid_spec(df, spec):
        return None

    plot_df = df.head(50)
    # Combine year + month into chronological YYYY-MM labels so month 12 doesn't plot after month 11.
    cols_lower = {str(c).lower(): c for c in plot_df.columns}
    if (
        str(spec.x).lower() == 'month'
        and 'year' in cols_lower
        and pd.api.types.is_numeric_dtype(plot_df[cols_lower['year']])
        and pd.api.types.is_numeric_dtype(plot_df[spec.x])
    ):
        yr_col = cols_lower['year']
        x_vals = [f'{int(y)}-{int(m):02d}' for y, m in zip(plot_df[yr_col], plot_df[spec.x])]
    else:
        x_vals = to_json_safe(plot_df[spec.x].tolist())
    y_vals = to_json_safe(plot_df[spec.y].tolist())

    if spec.chart_type == 'bar':
        trace = go.Bar(x=x_vals, y=y_vals)
    elif spec.chart_type == 'line':
        trace = go.Scatter(x=x_vals, y=y_vals, mode='lines+markers')
    elif spec.chart_type == 'scatter':
        trace = go.Scatter(x=x_vals, y=y_vals, mode='markers')
    elif spec.chart_type == 'pie':
        trace = go.Pie(labels=x_vals, values=y_vals)
    else:
        return None

    fig = go.Figure(data=[trace])
    layout: dict[str, Any] = {'title': spec.title}
    if spec.chart_type != 'pie':
        layout['xaxis'] = {'title': spec.x_label or spec.x}
        layout['yaxis'] = {'title': spec.y_label or spec.y}
    fig.update_layout(**layout)
    fig_json = fig.to_plotly_json()
    if isinstance(fig_json.get('layout'), dict):
        fig_json['layout'].pop('template', None)
    return to_json_safe(fig_json)
