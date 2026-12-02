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
    examples = retrieve(question, 'example', 3)
    terms = retrieve(question, 'glossary', 2)
    lines = []
    if examples:
        lines.append('## Similar solved questions (follow their style)')
        lines += [f'Q: {q}\nSQL: {sql}' for q, sql in examples]
    if terms:
        lines.append('## Glossary')
        lines += [f'- {term}: {meaning}' for term, meaning in terms]
    return '\n'.join(lines)