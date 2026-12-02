from collections.abc import Iterator
from decimal import Decimal

import pandas as pd
from langchain_core.messages import HumanMessage, SystemMessage

from app.agent.loader import build_llm_from_yaml
from app.errors import record_error


def format_cop(value: int | float | Decimal) -> str:
    """Format a numeric value as COP with dot thousand separators."""
    amount = float(value)
    if amount.is_integer():
        formatted = f'{int(round(amount)):,}'.replace(',', '.')
    else:
        formatted = f'{amount:,.2f}'.replace(',', '_').replace('.', ',').replace('_', '.')
    return f'${formatted} COP'


def _is_id_column(name: str) -> bool:
    low = str(name).lower()
    return low == 'id' or low.endswith(('_id', '_key'))


def summarize_df(df: pd.DataFrame, max_rows: int = 20) -> str:
    """Build a compact statistical summary + top rows without summing ID/key columns."""
    preview_limit = min(max_rows, 10) if len(df.columns) > 8 else max_rows
    lines = [f'Filas totales: {len(df)} | Columnas: {", ".join(map(str, df.columns))}']
    for col in df.columns:
        series = df[col].dropna()
        if series.empty:
            continue
        if pd.api.types.is_numeric_dtype(series) and not _is_id_column(col):
            lines.append(
                f'- {col}: suma={series.sum():,.2f}, min={series.min():,.2f}, '
                f'max={series.max():,.2f}, promedio={series.mean():,.2f}'
            )
        else:
            lines.append(f'- {col}: {series.nunique()} valores distintos')
    preview = df.head(preview_limit).to_markdown(index=False, floatfmt=',.2f')
    lines.append(f'\nPrimeras {min(len(df), preview_limit)} filas:\n{preview}')
    return '\n'.join(lines)


def _chunk_text(chunk) -> str:
    content = getattr(chunk, 'content', chunk)
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return ''.join(
            part.get('text', '')
            for part in content
            if isinstance(part, dict) and part.get('type') == 'text'
        )
    return str(content) if content else ''


def stream_analysis(
    question: str,
    df: pd.DataFrame,
    sql: str | None = None,
    *,
    usage_out: list[tuple[int, int, int]] | None = None,
) -> Iterator[str]:
    """Stream a humanized Spanish business analysis grounded in summarize_df(df)."""
    summary = summarize_df(df, max_rows=20)
    try:
        llm, spec = build_llm_from_yaml('analyst_agent', with_fallbacks=True)
        messages = [
            SystemMessage(content=spec.system_prompt),
            HumanMessage(
                content=(
                    f'Pregunta del usuario: {question}\n'
                    f'SQL ejecutado: {sql or "N/A"}\n\n'
                    f'Resumen y datos exactos:\n{summary}'
                )
            ),
        ]
        emitted = False
        for chunk in llm.stream(messages):
            usage = getattr(chunk, 'usage_metadata', None)
            if usage_out is not None and isinstance(usage, dict):
                inp = int(usage.get('input_tokens') or 0)
                out = int(usage.get('output_tokens') or 0)
                tot = int(usage.get('total_tokens') or (inp + out))
                if tot or inp or out:
                    usage_out.append((inp, out, tot))
            text = _chunk_text(chunk)
            if text:
                emitted = True
                yield text
        if not emitted:
            yield f'Se obtuvieron {len(df)} filas para tu consulta.\n{summary}'
    except Exception as error:
        record_error('analyst', error, question)
        yield f'No se pudo generar el análisis automático, pero aquí tienes el resumen exacto:\n{summary}'
