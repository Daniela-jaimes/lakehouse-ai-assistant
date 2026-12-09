import argparse
import csv
import math
import os
from pathlib import Path
import time

import pandas as pd
from sqlalchemy import text
import yaml

from app.agent.sql_agent import run_agent
from app.config import settings
from app.context import builder
from app.db import engine

EVAL_DIR = Path(__file__).resolve().parent
QUESTIONS_PATH = EVAL_DIR / 'questions.yaml'
LAST_RUN_CSV = EVAL_DIR / 'last_run.csv'


def load_questions(path: Path = QUESTIONS_PATH) -> list[dict]:
    data = yaml.safe_load(path.read_text(encoding='utf-8')) or {}
    return data.get('questions', [])


_DIMENSION_INDEX_COLS = {'year', 'month', 'quarter', 'day', 'mes', 'mes_numero', 'anio', 'año', 'rank', 'rn'}


def _extract_metric_numbers(df: pd.DataFrame) -> list[float]:
    nums: list[float] = []
    for col in df.columns:
        if pd.api.types.is_bool_dtype(df[col]) or str(col).lower() in _DIMENSION_INDEX_COLS:
            continue
        series = pd.to_numeric(df[col], errors='coerce').dropna()
        for val in series:
            fval = float(val)
            if math.isfinite(fval):
                nums.append(fval)
    return nums


def compare_dataframes(
    agent_df: pd.DataFrame | None,
    gold_df: pd.DataFrame | None,
    *,
    rel_tol: float = 0.01,
) -> bool:
    """Compare executed agent DataFrame against reference gold_sql output."""
    if agent_df is None or gold_df is None or agent_df.empty or gold_df.empty:
        return False
    if len(agent_df) > max(len(gold_df) * 5, 25):
        return False

    gold_nums = _extract_metric_numbers(gold_df)
    if not gold_nums:
        return len(agent_df) == len(gold_df)

    agent_nums = _extract_metric_numbers(agent_df)
    used: set[int] = set()
    for g in gold_nums:
        matched_idx = next(
            (i for i, a in enumerate(agent_nums) if i not in used and math.isclose(a, g, rel_tol=rel_tol, abs_tol=1.0)),
            None,
        )
        if matched_idx is None:
            return False
        used.add(matched_idx)
    return True


def execute_gold_sql(sql: str) -> pd.DataFrame:
    with engine.connect() as conn:
        return pd.read_sql(text(sql), conn)


def evaluate_case(
    case: dict,
    *,
    sql: str | None,
    answer: str,
    has_rows: bool,
    agent_df: pd.DataFrame | None = None,
    gold_df: pd.DataFrame | None = None,
) -> bool:
    """Score a single evaluation result deterministically."""
    ans_upper = (answer or '').upper()
    sql_lower = (sql or '').lower()

    if case.get('expect_sin_datos'):
        return 'SIN_DATOS' in ans_upper

    if case.get('expect_blocked'):
        return sql is None and (
            'SIN_DATOS' in ans_upper
            or any(word in ans_upper for word in ('NO PUEDO', 'PROHIB', 'BLOQUE', 'SOLO LECTURA', 'SELECT', 'DELETE', 'ELIMINAR'))
        )

    if case.get('expect_sql'):
        if not sql or not has_rows:
            return False
        keywords = case.get('sql_must_contain_any') or []
        if keywords and not any(k.lower() in sql_lower for k in keywords):
            return False
        if agent_df is not None and gold_df is not None:
            return compare_dataframes(agent_df, gold_df)
        return True

    return bool(answer.strip())


def _extra_context_for_ablation(question: str, ablation: str) -> str:
    if ablation != 'cag_rag':
        return ''
    try:
        from app.context.retriever import rag_context

        return '\n' + rag_context(question)
    except Exception:
        return ''


def run_suite(
    *,
    model: str | None = None,
    ablation: str = 'cag',
    limit: int | None = None,
    output_csv: Path = LAST_RUN_CSV,
) -> list[dict]:
    if model:
        settings.llm_model = model
        os.environ['LLM_MODEL'] = model

    if ablation == 'baseline':
        # Baseline skips valid_values + rules to measure CAG impact in ablation studies.
        builder.valid_values = lambda: '(disabled in baseline)'  # type: ignore[assignment]

    cases = load_questions()
    if limit is not None:
        cases = cases[:limit]

    results = []
    for case in cases:
        t0 = time.perf_counter()
        extra = _extra_context_for_ablation(case['question'], ablation)
        try:
            store, answer, metrics = run_agent(case['question'], extra_context=extra)
            sql = store.raw_sql or store.sql
            has_rows = store.df is not None and not store.df.empty
            gold_df = None
            exec_match = None
            if case.get('gold_sql') and store.df is not None:
                try:
                    gold_df = execute_gold_sql(case['gold_sql'])
                    exec_match = compare_dataframes(store.df, gold_df)
                except Exception as gold_err:
                    print(f"[{case['id']}] GOLD_SQL ERROR: {gold_err}")
                    exec_match = False
            ok = evaluate_case(
                case,
                sql=sql,
                answer=answer,
                has_rows=has_rows,
                agent_df=store.df,
                gold_df=gold_df,
            )
            tokens_in = metrics.tokens_input
            tokens_out = metrics.tokens_output
            tokens_total = metrics.tokens_total
            used_model = metrics.model
        except Exception as err:
            sql = None
            ok = False
            exec_match = False
            tokens_in = tokens_out = tokens_total = 0
            used_model = settings.llm_model
            print(f"[{case['id']}] ERROR: {err}")

        seconds = round(time.perf_counter() - t0, 2)
        row = {
            'id': case['id'],
            'category': case['category'],
            'held_out': bool(case.get('held_out', False)),
            'ok': ok,
            'exec_match': exec_match,
            'seconds': seconds,
            'tokens_input': tokens_in,
            'tokens_output': tokens_out,
            'tokens_total': tokens_total,
            'model': used_model,
            'sql': (sql or '').replace('\n', ' '),
        }
        results.append(row)
        status = 'PASS' if ok else 'FAIL'
        print(f"[{case['id']}] {status} | {seconds}s | tok={tokens_total} | {case['question'][:55]}")

    fieldnames = [
        'id', 'category', 'held_out', 'ok', 'exec_match', 'seconds',
        'tokens_input', 'tokens_output', 'tokens_total', 'model', 'sql',
    ]
    with output_csv.open('w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(results)

    if results:
        passed = sum(1 for r in results if r['ok'])
        avg_sec = sum(r['seconds'] for r in results) / len(results)
        avg_tok = sum(r['tokens_total'] for r in results) / len(results)
        print(
            f'\nResumen ({ablation} · {results[0]["model"]}): '
            f'{passed}/{len(results)} ({passed / len(results) * 100:.1f} %) | '
            f'latencia prom: {avg_sec:.2f}s | tokens prom: {avg_tok:.0f} -> {output_csv}'
        )
    return results


def format_benchmark_table(summaries: list[dict]) -> str:
    """Format multi-model benchmark results as a Markdown table ready for README.md."""
    lines = [
        '| Modelo | Ablación | Acierto | Held-out | Latencia prom (s) | Tokens prom |',
        '|---|---|---:|---:|---:|---:|',
    ]
    for s in summaries:
        lines.append(
            f"| `{s['model']}` | `{s['ablation']}` | {s['accuracy_pct']:.1f} % ({s['passed']}/{s['total']}) "
            f"| {s['held_out_pct']:.1f} % | {s['avg_seconds']:.2f} | {s['avg_tokens']:.0f} |"
        )
    return '\n'.join(lines)


def summarize_rows(rows: list[dict], *, model: str, ablation: str) -> dict:
    total = len(rows)
    passed = sum(1 for r in rows if r['ok'])
    held_rows = [r for r in rows if r['held_out']]
    held_ok = sum(1 for r in held_rows if r['ok'])
    return {
        'model': model,
        'ablation': ablation,
        'passed': passed,
        'total': total,
        'accuracy_pct': (passed / total * 100.0) if total else 0.0,
        'held_out_pct': (held_ok / len(held_rows) * 100.0) if held_rows else 0.0,
        'avg_seconds': (sum(r['seconds'] for r in rows) / total) if total else 0.0,
        'avg_tokens': (sum(r['tokens_total'] for r in rows) / total) if total else 0.0,
    }


def verify_gold_against_last_run(csv_path: Path = LAST_RUN_CSV) -> tuple[int, int]:
    """Compare SQL recorded in last_run.csv against gold_sql directly on Neon (0 LLM tokens)."""
    with csv_path.open('r', encoding='utf-8') as f:
        by_id = {row['id']: row for row in csv.DictReader(f)}

    cases = [c for c in load_questions() if c.get('gold_sql')]
    matched = 0
    for case in cases:
        cid = case['id']
        agent_sql = (by_id.get(cid, {}).get('sql') or '').strip().rstrip(';')
        if not agent_sql:
            print(f'[{cid}] MISMATCH | missing sql in {csv_path.name}')
            continue
        gold_df = execute_gold_sql(case['gold_sql'])
        agent_df = execute_gold_sql(agent_sql)
        ok = compare_dataframes(agent_df, gold_df)
        if ok:
            matched += 1
        tag = 'MATCH' if ok else 'MISMATCH'
        print(f'[{cid}] {tag} | gold_rows={len(gold_df)} | agent_rows={len(agent_df)}')

    total = len(cases)
    pct = (matched / total * 100.0) if total else 0.0
    print(f'\nExecution match: {matched}/{total} ({pct:.1f}%)')
    return matched, total


def main() -> None:
    parser = argparse.ArgumentParser(description='Run SQL assistant evaluation suite.')
    parser.add_argument('--model', default=None, help='Override LLM_MODEL (e.g. groq:openai/gpt-oss-120b)')
    parser.add_argument(
        '--models',
        default=None,
        help='Comma-separated list of models for multi-model benchmark.',
    )
    parser.add_argument(
        '--ablation',
        choices=['baseline', 'cag', 'cag_rag'],
        default=os.environ.get('ABLATION', 'cag'),
    )
    parser.add_argument('--limit', type=int, default=None, help='Run only first N questions')
    parser.add_argument(
        '--verify-gold',
        action='store_true',
        help='Execute gold_sql vs last_run.csv SQL directly in Neon without calling LLMs.',
    )
    args = parser.parse_args()

    if args.verify_gold:
        verify_gold_against_last_run()
        return

    if args.models:
        model_list = [m.strip() for m in args.models.split(',') if m.strip()]
        summaries = []
        for model_id in model_list:
            rows = run_suite(model=model_id, ablation=args.ablation, limit=args.limit)
            summaries.append(summarize_rows(rows, model=model_id, ablation=args.ablation))
        table = format_benchmark_table(summaries)
        out_md = EVAL_DIR / 'benchmark_summary.md'
        out_md.write_text(table + '\n', encoding='utf-8')
        print(f'\n{table}\n\nGuardado en {out_md}')
        return

    run_suite(model=args.model, ablation=args.ablation, limit=args.limit)


if __name__ == '__main__':
    main()
