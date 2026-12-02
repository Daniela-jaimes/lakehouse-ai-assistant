from fastapi import APIRouter
from sqlalchemy import text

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
    errors = dump_errors_to_console()
    return {'count': len(errors), 'errors': errors}
