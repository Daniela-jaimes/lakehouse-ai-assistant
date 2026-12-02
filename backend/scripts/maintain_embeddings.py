"""Incremental diff-based maintenance for rag.knowledge embeddings (384 dims)."""

import argparse
from hashlib import sha256
import math
import os
from pathlib import Path
import re
import sys
import unicodedata

from dotenv import load_dotenv
import yaml

EXPECTED_DIM = 384
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
REPO_ROOT = BACKEND_DIR.parent
DEFAULT_KNOWLEDGE = BACKEND_DIR / 'rag' / 'knowledge.yaml'
DEFAULT_EVAL = BACKEND_DIR / 'eval' / 'questions.yaml'


def _norm(text: str) -> str:
    decomposed = unicodedata.normalize('NFKD', text.lower())
    no_accents = ''.join(ch for ch in decomposed if not unicodedata.combining(ch))
    cleaned = re.sub(r'[^a-z0-9\s]', ' ', no_accents)
    return ' '.join(cleaned.split())


def item_hash(kind: str, question: str, content: str) -> str:
    payload = f'{kind}\n{question.strip()}\n{content.strip()}'.encode('utf-8')
    return sha256(payload).hexdigest()


def load_knowledge_items(path: Path = DEFAULT_KNOWLEDGE) -> list[dict]:
    data = yaml.safe_load(path.read_text(encoding='utf-8')) or {}
    items = []
    for kind, section in (('example', 'examples'), ('glossary', 'glossary')):
        for entry in data.get(section, []) or []:
            q = str(entry['question']).strip()
            c = str(entry['content']).strip()
            items.append({
                'kind': kind,
                'question': q,
                'content': c,
                'content_hash': item_hash(kind, q, c),
            })
    return items


def check_eval_overlap(items: list[dict], eval_path: Path = DEFAULT_EVAL) -> list[str]:
    """Return any normalized questions present in both knowledge.yaml and eval/questions.yaml."""
    if not eval_path.exists():
        return []
    eval_data = yaml.safe_load(eval_path.read_text(encoding='utf-8')) or {}
    eval_norms = {_norm(q['question']) for q in eval_data.get('questions', [])}
    return [
        item['question']
        for item in items
        if item['kind'] == 'example' and _norm(item['question']) in eval_norms
    ]


def validate_vector(vector) -> list[float]:
    """Ensure embedding is exactly 384 finite floats."""
    values = [float(x) for x in vector]
    if len(values) != EXPECTED_DIM:
        raise ValueError(f'expected {EXPECTED_DIM} dimensions, got {len(values)}')
    if any(math.isnan(x) or math.isinf(x) for x in values):
        raise ValueError('embedding contains NaN or Inf values')
    return values


def compute_diff(
    desired: list[dict],
    existing: dict[tuple[str, str], str],
) -> tuple[list[dict], list[dict], list[tuple[str, str]]]:
    """Return (to_insert, to_update, orphans) comparing desired items against DB hashes."""
    desired_keys = {(item['kind'], item['question']) for item in desired}
    to_insert = []
    to_update = []
    for item in desired:
        key = (item['kind'], item['question'])
        if key not in existing:
            to_insert.append(item)
        elif existing[key] != item['content_hash']:
            to_update.append(item)
    orphans = [key for key in existing if key not in desired_keys]
    return to_insert, to_update, orphans


def _vector_literal(values: list[float]) -> str:
    return '[' + ','.join(f'{x:.6f}' for x in values) + ']'


def maintain(
    *,
    knowledge_path: Path = DEFAULT_KNOWLEDGE,
    eval_path: Path = DEFAULT_EVAL,
    dry_run: bool = False,
    prune: bool = False,
) -> dict:
    items = load_knowledge_items(knowledge_path)
    overlaps = check_eval_overlap(items, eval_path)
    if overlaps:
        raise ValueError(f'Overlap with eval/questions.yaml: {overlaps}')

    if dry_run:
        print(
            f'[DRY-RUN] {len(items)} items validados '
            f'({sum(1 for i in items if i["kind"] == "example")} examples, '
            f'{sum(1 for i in items if i["kind"] == "glossary")} glossary), '
            f'0 solapamientos con eval.'
        )
        return {'total': len(items), 'inserted': 0, 'updated': 0, 'pruned': 0, 'dry_run': True}

    owner_env = REPO_ROOT / '.env.owner'
    if owner_env.exists():
        load_dotenv(owner_env)
    url = os.environ.get('DATABASE_URL_OWNER')
    if not url:
        raise SystemExit('DATABASE_URL_OWNER no definido. Carga .env.owner antes de ejecutar.')
    url = url.replace('postgresql+psycopg://', 'postgresql://', 1)

    import psycopg
    from app.context.retriever import get_embedding_model

    model = get_embedding_model()

    with psycopg.connect(url) as conn:
        with conn.cursor() as cur:
            cur.execute('SELECT kind, question, content_hash FROM rag.knowledge')
            existing = {(k, q): h for k, q, h in cur.fetchall()}

            to_insert, to_update, orphans = compute_diff(items, existing)
            changed = to_insert + to_update

            if changed:
                texts = [f"{item['question']}\n{item['content']}" for item in changed]
                vectors = [validate_vector(v) for v in model.embed(texts)]
                for item, vec in zip(changed, vectors):
                    cur.execute(
                        'INSERT INTO rag.knowledge (kind, question, content, content_hash, embedding) '
                        'VALUES (%s, %s, %s, %s, %s::vector) '
                        'ON CONFLICT (kind, question) DO UPDATE SET '
                        'content = EXCLUDED.content, '
                        'content_hash = EXCLUDED.content_hash, '
                        'embedding = EXCLUDED.embedding',
                        (
                            item['kind'],
                            item['question'],
                            item['content'],
                            item['content_hash'],
                            _vector_literal(vec),
                        ),
                    )

            pruned = 0
            if prune and orphans:
                for kind, question in orphans:
                    cur.execute(
                        'DELETE FROM rag.knowledge WHERE kind = %s AND question = %s',
                        (kind, question),
                    )
                    pruned += 1
        conn.commit()

    summary = {
        'total': len(items),
        'inserted': len(to_insert),
        'updated': len(to_update),
        'unchanged': len(items) - len(changed),
        'orphans': len(orphans),
        'pruned': pruned,
        'dry_run': False,
    }
    print(f'[EMBEDDINGS] {summary}')
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description='Maintain rag.knowledge embeddings incrementally.')
    parser.add_argument('--dry-run', action='store_true', help='Validate YAML and overlap without DB writes.')
    parser.add_argument('--prune', action='store_true', help='Delete DB rows no longer in knowledge.yaml.')
    args = parser.parse_args()
    maintain(dry_run=args.dry_run, prune=args.prune)


if __name__ == '__main__':
    main()
