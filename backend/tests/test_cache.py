import json
from types import SimpleNamespace

from app import pipeline
from app.cache import EventCache, normalize_question, replay_events, response_cache
from app.main import app
from app.routers import ask as ask_router


def test_normalize_question_ignores_accents_case_punctuation_and_spaces():
    a = normalize_question('  ¿Cuánto se vendió en Octubre?!  ')
    b = normalize_question('cuanto   se vendio en octubre')
    assert a == b == 'cuanto se vendio en octubre'


def test_event_cache_lru_eviction_and_error_skip():
    cache = EventCache(maxsize=2, ttl_seconds=60)
    ok_events = [{'type': 'question', 'data': {'text': 'q', 'cached': False}}, {'type': 'done', 'data': {}}]
    err_events = [{'type': 'error', 'data': {'code': 'E', 'message': 'fail'}}, {'type': 'done', 'data': {}}]

    cache.set('err', err_events)
    assert cache.get('err') is None

    cache.set('primera', ok_events)
    cache.set('segunda', ok_events)
    assert cache.get('primera') is not None  # marks primera as most recently used
    cache.set('tercera', ok_events)  # evicts segunda

    assert cache.get('segunda') is None
    assert cache.get('primera') is not None
    assert cache.get('tercera') is not None


def test_replay_events_marks_cached_true_and_preserves_original():
    original = [
        {'type': 'question', 'data': {'text': '¿Ventas octubre?', 'cached': False}},
        {'type': 'answer', 'data': 'Total: $10 COP'},
        {'type': 'metrics', 'data': {'tokens_total': 500, 'elapsed_ms': 1200, 'cached': False}},
        {'type': 'done', 'data': {}},
    ]
    replayed = replay_events(original, question_text='ventas octubre', elapsed_ms=1)

    assert replayed[0]['data'] == {'text': 'ventas octubre', 'cached': True}
    assert replayed[2]['data']['cached'] is True
    assert replayed[2]['data']['elapsed_ms'] == 1
    assert original[0]['data']['cached'] is False


def test_pipeline_replays_cached_events_and_respects_bypass_cache(monkeypatch):
    response_cache.invalidate()
    calls = 0

    class FakeAgent:
        def stream(self, payload, config, stream_mode):
            nonlocal calls
            calls += 1
            yield {
                'model': {
                    'messages': [
                        SimpleNamespace(
                            content='SIN_DATOS: prueba',
                            tool_calls=[],
                            usage_metadata={'input_tokens': 100, 'output_tokens': 10, 'total_tokens': 110},
                        )
                    ]
                }
            }

    monkeypatch.setattr(pipeline, 'safe_rag_context', lambda _q: ('', 0, 0))
    monkeypatch.setattr(pipeline.builder, 'build_system_prompt', lambda **kw: 'PROMPT')
    monkeypatch.setattr(pipeline, 'build_agent', lambda store, prompt, spec: FakeAgent())

    first = [json.loads(line) for line in pipeline.stream_ndjson('¿Margen de ganancia?')]
    second = [json.loads(line) for line in pipeline.stream_ndjson('margen   de ganancia')]
    bypassed = [json.loads(line) for line in pipeline.stream_ndjson('margen de ganancia', bypass_cache=True)]

    assert calls == 2
    assert first[0]['data']['cached'] is False
    assert second[0]['data']['cached'] is True
    assert next(e['data'] for e in second if e['type'] == 'metrics')['cached'] is True
    assert bypassed[0]['data']['cached'] is False

    # DELETE /cache endpoint
    assert '/cache' in app.openapi()['paths']
    res_single = ask_router.clear_cache(question='¿Margen de ganancia?')
    assert res_single == {'cleared': 1, 'remaining': 0}
    response_cache.invalidate()
