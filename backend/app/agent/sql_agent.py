from dataclasses import dataclass, field
import time

import pandas as pd
from langchain.agents import create_agent
from langchain.agents.middleware import ModelFallbackMiddleware
from langchain.tools import tool
from sqlalchemy import text

from app.agent.loader import AgentSpec, load_agent_spec
from app.agent.safety import validate_and_limit
from app.config import settings
from app.context.builder import build_system_prompt
from app.db import engine, get_db
from app.errors import record_error
from app.llm import build_fallback_llms, build_fallback_specs, get_llm
from app.schemas import Metrics


class _LoggingFallback(ModelFallbackMiddleware):
    """Log primary model errors before falling back so failures aren't hidden."""

    def wrap_model_call(self, request, handler):
        tried_primary = False

        def logged_handler(req):
            nonlocal tried_primary
            try:
                return handler(req)
            except Exception as err:
                if not tried_primary:
                    tried_primary = True
                    record_error("llm_primary", err, settings.llm_model)
                raise

        return super().wrap_model_call(request, logged_handler)


@dataclass
class ResultStore:
    sql: str | None = None
    raw_sql: str | None = None
    df: pd.DataFrame | None = None
    events: list[dict] = field(default_factory=list)


def text_of(message) -> str:
    """Extrae el contenido de un mensaje del agente."""

    content = message.content

    if isinstance(content, str):
        return content

    if isinstance(content, list):
        return "".join(
            part.get("text", "")
            for part in content
            if isinstance(part, dict) and part.get("type") == "text"
        )

    return str(content)


def build_agent(store: ResultStore, system_prompt: str, spec: AgentSpec | None = None):
    """Construye el agente a partir de su definición YAML."""

    spec = spec or load_agent_spec()
    llm = get_llm(spec)

    # Only load SQLDatabaseToolkit if the YAML explicitly asks for extra toolkit tools.
    toolkit_tools = {}
    if any(name != "sql_db_query" for name in spec.tools):
        from langchain_community.agent_toolkits import SQLDatabaseToolkit

        toolkit_tools = {
            tool_item.name: tool_item
            for tool_item in SQLDatabaseToolkit(db=get_db(), llm=llm).get_tools()
            if tool_item.name != "sql_db_query"
        }

    @tool
    def sql_db_query(query: str) -> str:
        """
        Ejecuta una única consulta SELECT de solo lectura
        sobre el modelo Gold del Lakehouse.
        """

        raw_sql = query.strip()
        try:
            safe_query = validate_and_limit(
                query,
                settings.max_rows
            )
            store.events.append({
                "type": "sql_validation",
                "data": {
                    "status": "ok",
                    "raw_sql": raw_sql,
                    "safe_sql": safe_query,
                    "error": None,
                },
            })
        except Exception as error:
            store.events.append({
                "type": "sql_validation",
                "data": {
                    "status": "rejected",
                    "raw_sql": raw_sql,
                    "safe_sql": None,
                    "error": str(error),
                },
            })
            record_error("sql_db_query", error, query)
            return f"Error al validar la consulta SQL: {error}"

        try:
            with engine.connect() as connection:
                df = pd.read_sql(
                    text(safe_query),
                    connection
                )

            store.raw_sql = raw_sql
            store.sql = safe_query
            store.df = df

            preview = "" if df.empty else df.head(5).to_markdown(index=False)
            store.events.append({
                "type": "tool_result",
                "data": {
                    "name": "sql_db_query",
                    "rows": len(df),
                    "preview": preview,
                },
            })

            if df.empty:
                return "La consulta se ejecutó correctamente, pero no devolvió resultados."

            preview_rows = 10 if len(df.columns) > 6 else 25
            note = (
                f"\n(mostrando {preview_rows} de {len(df)} filas; NO faltan datos, el resto está en la tabla completa)"
                if len(df) > preview_rows
                else f"\n({len(df)} filas obtenidas)"
            )
            return df.head(preview_rows).to_markdown(index=False, floatfmt=",.2f") + note

        except Exception as error:
            record_error("sql_db_query", error, query)
            return f"Error al ejecutar la consulta SQL: {error}"

    available = {**toolkit_tools, "sql_db_query": sql_db_query}
    unknown = [name for name in spec.tools if name not in available]
    if unknown:
        raise ValueError(f"unknown tools in agent YAML: {unknown}")

    fallback_specs = build_fallback_specs(spec)
    fallback_llms = build_fallback_llms(spec)
    middleware = [_LoggingFallback(*fallback_llms)] if fallback_llms else []
    fallback_names = [m for m, _ in fallback_specs]
    print(f"[LLM] primary={settings.llm_model} | fallbacks={fallback_names}", flush=True)

    return create_agent(
        model=llm,
        tools=[available[name] for name in spec.tools],
        system_prompt=system_prompt,
        middleware=middleware,
    )


def extract_usage(messages: list) -> tuple[int, int, int]:
    """Sum token usage_metadata across LangChain agent messages."""
    tokens_in = 0
    tokens_out = 0
    tokens_total = 0
    for msg in messages:
        usage = getattr(msg, "usage_metadata", None)
        if not isinstance(usage, dict):
            continue
        inp = int(usage.get("input_tokens") or 0)
        out = int(usage.get("output_tokens") or 0)
        tot = int(usage.get("total_tokens") or (inp + out))
        tokens_in += inp
        tokens_out += out
        tokens_total += tot
    return tokens_in, tokens_out, tokens_total


def run_agent(
    question: str,
    *,
    extra_context: str = "",
    spec: AgentSpec | None = None,
) -> tuple[ResultStore, str, Metrics]:
    """Run the SQL agent and return (store, answer, metrics)."""
    store = ResultStore()
    spec = spec or load_agent_spec()
    started = time.perf_counter()

    agent = build_agent(
        store,
        build_system_prompt(extra=extra_context, spec=spec),
        spec,
    )

    result = agent.invoke(
        {"messages": [{"role": "user", "content": question}]},
        config={"recursion_limit": spec.recursion_limit},
    )

    messages = result.get("messages", [])
    answer = text_of(messages[-1]) if messages else "El agente no generó una respuesta."
    tokens_in, tokens_out, tokens_total = extract_usage(messages)
    metrics = Metrics(
        tokens_input=tokens_in,
        tokens_output=tokens_out,
        tokens_total=tokens_total,
        elapsed_ms=int((time.perf_counter() - started) * 1000),
        model=settings.llm_model or spec.llm.model,
        cached=False,
    )
    return store, answer, metrics


def answer_sync(question: str) -> dict:
    """Procesa una pregunta y devuelve SQL, datos, respuesta y métricas."""
    started = time.perf_counter()
    try:
        store, answer, metrics = run_agent(question)
        return {
            "question": question,
            "sql": store.sql,
            "raw_sql": store.raw_sql,
            "columns": [] if store.df is None else list(store.df.columns),
            "rows": [] if store.df is None else store.df.head(50).to_dict("records"),
            "answer": answer,
            "metrics": metrics.model_dump(),
        }
    except Exception as error:
        record_error("answer_sync", error, question)
        return {
            "question": question,
            "sql": None,
            "raw_sql": None,
            "columns": [],
            "rows": [],
            "answer": f"Error al procesar la pregunta: {error}",
            "metrics": Metrics(
                elapsed_ms=int((time.perf_counter() - started) * 1000),
                model=settings.llm_model,
                cached=False,
            ).model_dump(),
        }
