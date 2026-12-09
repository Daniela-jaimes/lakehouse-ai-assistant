from collections.abc import Iterator
from decimal import Decimal
import math
import re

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


_NON_METRIC_COLS = {'year', 'month', 'quarter', 'day', 'anio', 'año', 'mes', 'mes_numero'}
_NUMBER_RE = re.compile(
    r'(\$)?\s*(\d[\d.,]*)\s*(%|(?:mil\s+millones|millones|mill[oó]n|MM|[kMB]|COP)\b)?',
    re.IGNORECASE,
)


def _parse_colombian_number(raw: str, suffix: str | None) -> float | None:
    cleaned = raw.strip().rstrip('.,')
    if not cleaned:
        return None
    if '.' in cleaned and ',' in cleaned:
        if cleaned.rfind(',') > cleaned.rfind('.'):
            cleaned = cleaned.replace('.', '').replace(',', '.')
        else:
            cleaned = cleaned.replace(',', '')
    elif '.' in cleaned:
        if re.fullmatch(r'\d{1,3}(?:\.\d{3})+', cleaned):
            cleaned = cleaned.replace('.', '')
    elif ',' in cleaned:
        if re.fullmatch(r'\d{1,3}(?:,\d{3})+', cleaned):
            cleaned = cleaned.replace(',', '')
        else:
            cleaned = cleaned.replace(',', '.')
    try:
        value = float(cleaned)
    except ValueError:
        return None
    sfx = ' '.join((suffix or '').lower().split())
    if sfx == 'k':
        value *= 1e3
    elif sfx in {'m', 'millon', 'millón', 'millones'}:
        value *= 1e6
    elif sfx in {'b', 'mm', 'mil millones'}:
        value *= 1e9
    return value if math.isfinite(value) else None


def verify_analysis_numbers(text: str, df: pd.DataFrame | None) -> dict:
    """Verify figures cited in written analysis against the executed DataFrame."""
    if df is None or df.empty or not text or not text.strip():
        return {'verified': False, 'checked': 0, 'matched': 0}

    grounded: list[float] = [float(len(df))]
    for col in df.columns:
        if pd.api.types.is_bool_dtype(df[col]):
            continue
        series = pd.to_numeric(df[col], errors='coerce').dropna()
        vals = [float(v) for v in series if math.isfinite(float(v))]
        if not vals:
            continue
        grounded.extend(vals)
        if _is_id_column(col) or str(col).lower() in _NON_METRIC_COLS:
            continue
        col_sum = sum(vals)
        col_mean = col_sum / len(vals)
        grounded.extend([col_sum, col_mean, min(vals), max(vals)])
        if col_sum != 0:
            for v in vals:
                grounded.append(v / col_sum * 100.0)
                grounded.append(v / col_sum)
        if len(vals) >= 2 and vals[1] != 0:
            grounded.extend([vals[0] - vals[1], (vals[0] - vals[1]) / vals[1] * 100.0, vals[0] / vals[1]])

    scrubbed = re.sub(r'\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b', ' ', text)
    checked = 0
    matched = 0
    for match in _NUMBER_RE.finditer(scrubbed):
        has_currency = bool(match.group(1))
        suffix = (match.group(3) or '').strip()
        sfx_low = suffix.lower()
        val = _parse_colombian_number(match.group(2), suffix)
        if val is None:
            continue
        has_scale = sfx_low in {'k', 'm', 'b', 'mm', 'millon', 'millón', 'millones', 'mil millones'}
        if not has_currency and sfx_low != '%' and not has_scale:
            if 2020 <= val <= 2035 or val < 100:
                continue
        if not has_currency and sfx_low == '%' and math.isclose(val, 20.0, abs_tol=0.01):
            continue
        checked += 1
        if any(math.isclose(val, g, rel_tol=0.02, abs_tol=1.0) for g in grounded):
            matched += 1

    return {'verified': checked > 0 and matched == checked, 'checked': checked, 'matched': matched}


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
