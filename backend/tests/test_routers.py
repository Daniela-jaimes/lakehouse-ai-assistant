from contextlib import contextmanager

from fastapi import HTTPException
import pytest

from app.errors import RECENT_ERRORS, record_error
from app.main import app
from app.routers import ask as ask_router
from app.routers import health as health_router
from app.schemas import AskRequest, AskSyncResponse, Metrics


def test_app_registers_centralized_router_endpoints():
    paths = set(app.openapi()['paths'])
    assert '/health' in paths
    assert '/ask/sync' in paths
    assert '/errors' in paths


def test_health_router_executes_select_1(monkeypatch):
    executed = []

    class FakeConn:
        def execute(self, query):
            executed.append(str(query))

    class FakeEngine:
        @contextmanager
        def connect(self):
            yield FakeConn()

    monkeypatch.setattr(health_router, 'engine', FakeEngine())
    assert health_router.health() == {'status': 'ok'}
    assert executed == ['SELECT 1']


def test_ask_router_validates_and_returns_response_with_metrics(monkeypatch):
    received = {}

    def fake_answer_sync(question: str) -> dict:
        received['question'] = question
        return {
            'question': question,
            'sql': 'SELECT * FROM (SELECT 1) AS q LIMIT 1000',
            'raw_sql': 'SELECT 1',
            'columns': ['total'],
            'rows': [{'total': 10}],
            'answer': 'Total: 10',
            'metrics': Metrics(
                tokens_input=500,
                tokens_output=80,
                tokens_total=580,
                elapsed_ms=420,
                model='groq:openai/gpt-oss-120b',
                cached=False,
            ).model_dump(),
        }

    monkeypatch.setattr(ask_router, 'answer_sync', fake_answer_sync)
    req = AskRequest(question='  ventas   octubre  ')
    assert req.bypass_cache is False

    raw = ask_router.ask_sync(req)
    validated = AskSyncResponse.model_validate(raw)
    assert received['question'] == 'ventas octubre'
    assert validated.raw_sql == 'SELECT 1'
    assert validated.metrics.tokens_total == 580


def test_ask_request_rejects_blank_only_input():
    with pytest.raises(ValueError):
        AskRequest(question='     ')


def test_errors_router_returns_404_when_debug_disabled(monkeypatch):
    monkeypatch.setattr(health_router.settings, 'debug', False)
    with pytest.raises(HTTPException) as exc:
        health_router.show_errors()
    assert exc.value.status_code == 404


def test_errors_router_dumps_to_console(capsys, monkeypatch):
    monkeypatch.setattr(health_router.settings, 'debug', True)
    RECENT_ERRORS.clear()
    record_error('validation', 'bad json', '/ask/sync')

    body = health_router.show_errors()
    assert body['count'] == 1
    assert body['errors'][0]['source'] == 'validation'

    out = capsys.readouterr().out
    assert '[ERROR]' in out
    assert '[ERRORS]' in out
    RECENT_ERRORS.clear()
