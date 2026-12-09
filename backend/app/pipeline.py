from collections.abc import Iterator
import json
import time

from app.agent.loader import load_agent_spec
from app.agent.sql_agent import ResultStore, build_agent, extract_usage, text_of
from app.analyst import stream_analysis, verify_analysis_numbers
from app.cache import replay_events, response_cache
from app.charts import build_figure, choose_chart, to_json_safe
from app.config import settings
from app.context import builder
from app.context.retriever import safe_rag_context
from app.errors import record_error
from app.schemas import Metrics


def _drain_messages(update: dict) -> list:
    messages = []
    for node_payload in update.values():
        if isinstance(node_payload, dict):
            node_msgs = node_payload.get('messages')
            if isinstance(node_msgs, list):
                messages.extend(node_msgs)
    return messages


def stream_events(
    question: str,
    *,
    bypass_cache: bool = False,
    use_rag: bool = True,
    extra_context: str = '',
    rag_examples: int = 0,
    rag_glossary: int = 0,
) -> Iterator[dict]:
    """Run SQL agent -> chart -> humanized analyst and yield structured pipeline events."""
    started = time.perf_counter()

    if not bypass_cache:
        cached = response_cache.get(question)
        if cached is not None:
            elapsed = max(1, int((time.perf_counter() - started) * 1000))
            yield from replay_events(cached, question_text=question, elapsed_ms=elapsed)
            return

    tokens_in = 0
    tokens_out = 0
    tokens_total = 0
    spec = load_agent_spec()
    active_model = settings.llm_model or spec.llm.model
    recorded: list[dict] = []
    had_error = False

    def emit(event: dict) -> dict:
        recorded.append(event)
        return event

    yield emit({'type': 'question', 'data': {'text': question, 'cached': False}})

    try:
        if use_rag and not extra_context:
            extra_context, rag_examples, rag_glossary = safe_rag_context(question)

        cag_cached = (
            builder.schema_info.cache_info().currsize > 0
            and builder.valid_values.cache_info().currsize > 0
        )
        system_prompt = builder.build_system_prompt(extra=extra_context, spec=spec)
        yield emit({
            'type': 'context',
            'data': {
                'cag_cached': cag_cached,
                'rag_examples': rag_examples,
                'rag_glossary': rag_glossary,
            },
        })

        store = ResultStore()
        agent = build_agent(store, system_prompt, spec)
        final_answer = ''

        for update in agent.stream(
            {'messages': [{'role': 'user', 'content': question}]},
            config={'recursion_limit': spec.recursion_limit},
            stream_mode='updates',
        ):
            msgs = _drain_messages(update)
            inp, out, tot = extract_usage(msgs)
            tokens_in += inp
            tokens_out += out
            tokens_total += tot

            for msg in msgs:
                for call in getattr(msg, 'tool_calls', None) or []:
                    yield emit({
                        'type': 'step',
                        'data': {
                            'name': call.get('name', ''),
                            'args': call.get('args', {}),
                        },
                    })
                content_text = text_of(msg)
                if content_text and not getattr(msg, 'tool_calls', None):
                    final_answer = content_text

            while store.events:
                yield emit(store.events.pop(0))

        if store.df is not None:
            yield emit({'type': 'sql', 'data': {'raw': store.raw_sql, 'executed': store.sql}})
            yield emit({
                'type': 'table',
                'data': {
                    'columns': list(store.df.columns),
                    'rows': to_json_safe(store.df.head(50).to_dict('records')),
                    'total_rows': len(store.df),
                },
            })

            if not store.df.empty:
                chart_spec, (c_in, c_out, c_tot) = choose_chart(store.df, question)
                tokens_in += c_in
                tokens_out += c_out
                tokens_total += c_tot
                figure = build_figure(store.df, chart_spec)
                if figure is not None:
                    yield emit({
                        'type': 'chart',
                        'data': {
                            'spec': chart_spec.model_dump(),
                            'figure': figure,
                        },
                    })

                analyst_usage: list[tuple[int, int, int]] = []
                analysis_chunks: list[str] = []
                for delta in stream_analysis(
                    question,
                    store.df,
                    store.raw_sql,
                    usage_out=analyst_usage,
                ):
                    analysis_chunks.append(delta)
                    yield emit({'type': 'analysis_delta', 'data': delta})
                yield emit({
                    'type': 'verification',
                    'data': verify_analysis_numbers(''.join(analysis_chunks), store.df),
                })
                for a_in, a_out, a_tot in analyst_usage:
                    tokens_in += a_in
                    tokens_out += a_out
                    tokens_total += a_tot
            else:
                yield emit({
                    'type': 'answer',
                    'data': final_answer or 'La consulta no devolvió resultados.',
                })
        else:
            yield emit({
                'type': 'answer',
                'data': final_answer or 'El agente no generó una respuesta.',
            })

    except Exception as error:
        had_error = True
        record_error('pipeline', error, question)
        yield emit({
            'type': 'error',
            'data': {
                'code': type(error).__name__,
                'message': str(error),
            },
        })
    finally:
        metrics = Metrics(
            tokens_input=tokens_in,
            tokens_output=tokens_out,
            tokens_total=tokens_total,
            elapsed_ms=int((time.perf_counter() - started) * 1000),
            model=active_model,
            cached=False,
        )
        yield emit({'type': 'metrics', 'data': metrics.model_dump()})
        yield emit({'type': 'done', 'data': {}})
        if not had_error:
            response_cache.set(question, recorded)


def stream_ndjson(question: str, **kwargs) -> Iterator[str]:
    """Encode pipeline events as newline-delimited JSON."""
    for event in stream_events(question, **kwargs):
        yield json.dumps(to_json_safe(event), ensure_ascii=False) + '\n'
