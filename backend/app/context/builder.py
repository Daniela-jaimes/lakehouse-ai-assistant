from functools import lru_cache
from pathlib import Path

from sqlalchemy import text

from app.db import GOLD_TABLES, engine

CATEGORICAL = [
    ('dim_product', 'category'),
    ('dim_geography', 'department'),
    ('dim_customer', 'age_group'),
    ('fact_sales', 'order_status'),
    ('fact_sales', 'payment_method'),
]


@lru_cache(maxsize=1)
def valid_values() -> str:
    """Query distinct categorical values and reference date once per process."""
    lines = []
    with engine.connect() as conn:
        for table, column in CATEGORICAL:
            query = text(
                f'SELECT DISTINCT {column} FROM gold.{table} '
                f'WHERE {column} IS NOT NULL ORDER BY 1'
            )
            rows = conn.execute(query).scalars().all()
            lines.append(f'- {table}.{column}: {rows}')
        ref_date = conn.execute(
            text('SELECT max(order_date) FROM gold.fact_sales')
        ).scalar()
    return '\n'.join(lines) + f'\n- reference date (today for the data): {ref_date}'


@lru_cache(maxsize=1)
def schema_info() -> str:
    """Build compact one-line-per-table DDL from information_schema (cached once)."""
    query = text(
        "SELECT table_name, column_name, data_type "
        "FROM information_schema.columns "
        "WHERE table_schema = 'gold' "
        "ORDER BY table_name, ordinal_position"
    )
    cols_by_table: dict[str, list[str]] = {t: [] for t in GOLD_TABLES}
    with engine.connect() as conn:
        for table_name, column_name, data_type in conn.execute(query).all():
            if table_name in cols_by_table:
                cols_by_table[table_name].append(f'{column_name} {data_type}')
    return '\n'.join(
        f'gold.{table}({", ".join(cols)})'
        for table, cols in cols_by_table.items()
        if cols
    )


def warmup_context() -> None:
    """Preload schema and valid values once at startup."""
    schema_info()
    valid_values()


def clear_context_cache() -> None:
    valid_values.cache_clear()
    schema_info.cache_clear()


def build_system_prompt(extra: str = '', spec=None) -> str:
    rules_name = spec.context.rules_file if spec and spec.context.rules_file else 'rules.md'
    rules = Path(__file__).with_name(rules_name).read_text(encoding='utf-8')
    if spec and spec.system_prompt:
        return spec.system_prompt.format(
            schema=schema_info(),
            valid_values=valid_values(),
            rules=rules,
            extra=extra,
        )
    return (
        'You are a senior data analyst. Answer in Spanish using ONLY the Gold '
        'model (PostgreSQL).\n'
        'Never invent tables or columns. Write ONE read-only SELECT, run it '
        'with sql_db_query and answer with the exact figures returned. '
        'If the model cannot answer (personal data, costs, margins), '
        'start the reply with SIN_DATOS: and explain why. '
        'Never write INSERT/UPDATE/DELETE/DDL.\n\n'
        f'## Schema\n{schema_info()}\n\n'
        f'## Valid values\n{valid_values()}\n\n'
        f'## Business rules\n{rules}\n{extra}'
    )