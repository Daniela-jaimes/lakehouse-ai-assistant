from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.context.builder import warmup_context
from app.errors import record_error
from app.routers import ask, health
from app.routers.health import show_errors  # noqa: F401
from app.schemas import AskRequest  # noqa: F401


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        warmup_context()
    except Exception as error:
        # Don't block startup if Neon is cold/unreachable; context will lazy-load on first query.
        record_error('startup_warmup', error, 'warmup_context')
    yield


app = FastAPI(title='Lakehouse AI Assistant', lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=['http://localhost:5173', 'http://127.0.0.1:5173'],
    allow_methods=['*'],
    allow_headers=['*'],
)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    detail = jsonable_encoder(exc.errors())
    record_error('validation', str(detail), request.url.path)
    return JSONResponse(status_code=422, content={'detail': detail})


@app.exception_handler(Exception)
async def unhandled_error_handler(request: Request, exc: Exception):
    record_error('unhandled', exc, request.url.path)
    return JSONResponse(status_code=500, content={'detail': str(exc)})


app.include_router(health.router)
app.include_router(ask.router)
