CREATE EXTENSION IF NOT EXISTS vector;
CREATE SCHEMA IF NOT EXISTS rag;

CREATE TABLE IF NOT EXISTS rag.knowledge (
  id serial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('example', 'glossary')),
  question text NOT NULL,
  content text NOT NULL,
  content_hash text NOT NULL,
  embedding vector(384) NOT NULL,
  UNIQUE (kind, question)
);
