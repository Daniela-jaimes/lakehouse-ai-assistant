from fastapi import APIRouter, HTTPException
from sqlalchemy import text

from app.config import settings
from app.db import engine
from app.errors import dump_errors_to_console

router = APIRouter(tags=['health'])


@router.get('/health')
def health():
    with engine.connect() as conn:
        conn.execute(text('SELECT 1'))
    return {'status': 'ok'}


@router.get('/errors')
def show_errors():
    if not settings.debug:
        raise HTTPException(status_code=404, detail='Not found')
    errors = dump_errors_to_console()
    return {'count': len(errors), 'errors': errors}
