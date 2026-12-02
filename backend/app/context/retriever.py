from functools import lru_cache

from sqlalchemy import text

from app.db import engine

EMBEDDING_MODEL = 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'


@lru_cache(maxsize=1)
def get_embedding_model():
    """Load the 384-dim ONNX embedding model lazily on first RAG call."""
    from fastembed import TextEmbedding

    return TextEmbedding(EMBEDDING_MODEL)


def embed_literal(value: str) -> str:
    vector = next(iter(get_embedding_model().embed([value])))
    return '[' + ','.join(f'{x:.6f}' for x in vector) + ']'


def retrieve(question: str, kind: str, k: int):
    sql = text(
        'SELECT question, content FROM rag.knowledge WHERE kind = :kind '
        'ORDER BY embedding <=> CAST(:vec AS vector) LIMIT :k'
    )
    with engine.connect() as conn:
        return conn.execute(
            sql,
            {'kind': kind, 'vec': embed_literal(question), 'k': k},
        ).all()


def rag_context(question: str) -> str:
    text_out, _, _ = rag_context_with_counts(question)
    return text_out


def rag_context_with_counts(question: str) -> tuple[str, int, int]:
    examples = retrieve(question, 'example', 3)
    terms = retrieve(question, 'glossary', 2)
    lines = []
    if examples:
        lines.append('## Similar solved questions (follow their style)')
        lines += [f'Q: {q}\nSQL: {sql}' for q, sql in examples]
    if terms:
        lines.append('## Glossary')
        lines += [f'- {term}: {meaning}' for term, meaning in terms]
    return '\n'.join(lines), len(examples), len(terms)


def safe_rag_context(question: str) -> tuple[str, int, int]:
    """Return RAG context if rag.knowledge has rows; skip ONNX load when empty or unavailable."""
    try:
        with engine.connect() as conn:
            has_rows = conn.execute(
                text('SELECT EXISTS (SELECT 1 FROM rag.knowledge LIMIT 1)')
            ).scalar()
        if not has_rows:
            return '', 0, 0
        ctx, n_ex, n_gl = rag_context_with_counts(question)
        return (f'\n{ctx}' if ctx else ''), n_ex, n_gl
    except Exception:
        return '', 0, 0