import argparse
import csv
import os
from pathlib import Path
import time

import yaml

from app.agent.sql_agent import run_agent
from app.config import settings
from app.context import builder

EVAL_DIR = Path(__file__).resolve().parent
QUESTIONS_PATH = EVAL_DIR / 'questions.yaml'
LAST_RUN_CSV = EVAL_DIR / 'last_run.csv'


def load_questions(path: Path = QUESTIONS_PATH) -> list[dict]:
    data = yaml.safe_load(path.read_text(encoding='utf-8')) or {}
    return data.get('questions', [])


def evaluate_case(case: dict, *, sql: str | None, answer: str, has_rows: bool) -> bool:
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
            ok = evaluate_case(case, sql=sql, answer=answer, has_rows=has_rows)
            tokens_in = metrics.tokens_input
            tokens_out = metrics.tokens_output
            tokens_total = metrics.tokens_total
            used_model = metrics.model
        except Exception as err:
            sql = None
            ok = False
            tokens_in = tokens_out = tokens_total = 0
            used_model = settings.llm_model
            print(f"[{case['id']}] ERROR: {err}")

        seconds = round(time.perf_counter() - t0, 2)
        row = {
            'id': case['id'],
            'category': case['category'],
            'held_out': bool(case.get('held_out', False)),
            'ok': ok,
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
        'id', 'category', 'held_out', 'ok', 'seconds',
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
    args = parser.parse_args()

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
