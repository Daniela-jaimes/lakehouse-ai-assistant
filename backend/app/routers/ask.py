from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.agent.sql_agent import answer_sync
from app.cache import response_cache
from app.pipeline import stream_ndjson
from app.schemas import AskRequest, AskSyncResponse

router = APIRouter(tags=['ask'])


@router.post('/ask')
def ask_stream(request: AskRequest):
    return StreamingResponse(
        stream_ndjson(request.question, bypass_cache=request.bypass_cache),
        media_type='application/x-ndjson',
        headers={
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
        },
    )


@router.post('/ask/sync', response_model=AskSyncResponse)
def ask_sync(request: AskRequest):
    return answer_sync(request.question)


@router.delete('/cache')
def clear_cache(question: str | None = None):
    cleared = response_cache.invalidate(question)
    return {'cleared': cleared, 'remaining': len(response_cache)}
