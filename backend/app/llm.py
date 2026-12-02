
from langchain.chat_models import init_chat_model
from langchain_core.rate_limiters import InMemoryRateLimiter

from app.agent.loader import AgentSpec
from app.config import settings

DEFAULT_GROQ_MODEL = 'groq:openai/gpt-oss-120b'
DEFAULT_GEMINI_MODEL = 'google_genai:gemini-3.8-flash'

_limiter = InMemoryRateLimiter(
    requests_per_second=settings.llm_rpm / 60,
    max_bucket_size=2,
)


def get_llm(
    spec: AgentSpec | None = None,
    *,
    model: str | None = None,
    temperature: float | None = None,
    max_tokens: int | None = None,
    timeout: float | None = None,
    api_key_override: str | None = None,
):
    """Inicializa el modelo LLM con límite de solicitudes, max_tokens, timeout y API Key."""
    resolved_model = model or settings.llm_model or (spec.llm.model if spec else DEFAULT_GROQ_MODEL)
    resolved_temp = (
        temperature
        if temperature is not None
        else (spec.llm.temperature if spec else 0)
    )
    resolved_max_tokens = (
        max_tokens
        if max_tokens is not None
        else (spec.llm.max_tokens if spec else 1024)
    )
    resolved_timeout = (
        timeout
        if timeout is not None
        else (spec.llm.timeout if spec else settings.llm_timeout)
    )

    kwargs = {'max_tokens': resolved_max_tokens}

    if resolved_model.startswith('google_genai:'):
        kwargs['timeout'] = resolved_timeout
        kwargs['max_retries'] = 1
        key = api_key_override or settings.google_api_key
        if key:
            kwargs['google_api_key'] = key
    elif resolved_model.startswith('groq:'):
        kwargs['request_timeout'] = resolved_timeout
        if 'gpt-oss' in resolved_model:
            kwargs['reasoning_effort'] = 'low'
        key = api_key_override or settings.groq_api_key
        if key:
            kwargs['api_key'] = key

    return init_chat_model(
        resolved_model,
        temperature=resolved_temp,
        rate_limiter=_limiter,
        **kwargs,
    )


def build_fallback_specs(
    spec: AgentSpec | None = None,
    *,
    primary_model: str | None = None,
) -> list[tuple[str, str | None]]:
    """Return ordered (model, api_key_override) backups using only configured providers."""
    primary = primary_model or settings.llm_model or (spec.llm.model if spec else DEFAULT_GROQ_MODEL)
    active_google_key = settings.google_api_key
    other_google_key = (
        settings.google_api_key_2
        if settings.active_google_key == 1
        else settings.google_api_key_1
    )
    seen: set[tuple[str, str | None]] = {
        (primary, active_google_key if primary.startswith('google_genai:') else None)
    }
    candidates: list[tuple[str, str | None]] = []

    def add(model_id: str | None, key_override: str | None = None) -> None:
        if not model_id:
            return
        if model_id.startswith('groq:') and not (key_override or settings.groq_api_key):
            return
        if model_id.startswith('google_genai:') and not (key_override or settings.google_api_key):
            return
        token = (model_id, key_override if model_id.startswith('google_genai:') else None)
        if token not in seen:
            seen.add(token)
            candidates.append((model_id, key_override))

    yaml_fallback = spec.llm.fallback_model if spec else None
    if yaml_fallback:
        key = active_google_key if yaml_fallback.startswith('google_genai:') else None
        add(yaml_fallback, key)

    if primary.startswith('google_genai:'):
        if other_google_key and other_google_key != active_google_key:
            add(primary, other_google_key)
        add(DEFAULT_GROQ_MODEL)
    elif primary.startswith('groq:'):
        add(DEFAULT_GEMINI_MODEL, active_google_key)
        if other_google_key and other_google_key != active_google_key:
            add(DEFAULT_GEMINI_MODEL, other_google_key)
    else:
        add(DEFAULT_GROQ_MODEL)
        add(DEFAULT_GEMINI_MODEL, active_google_key)

    if settings.ollama_model:
        add(settings.ollama_model)

    return candidates


def build_fallback_llms(spec: AgentSpec | None = None, *, primary_model: str | None = None) -> list:
    return [
        get_llm(spec, model=model_id, api_key_override=key_override)
        for model_id, key_override in build_fallback_specs(spec, primary_model=primary_model)
    ]


def get_llm_with_fallbacks(spec: AgentSpec | None = None, **overrides):
    """Return primary LLM wrapped with LangChain with_fallbacks for configured backups."""
    primary = get_llm(spec, **overrides)
    fallbacks = build_fallback_llms(spec, primary_model=overrides.get('model'))
    return primary.with_fallbacks(fallbacks) if fallbacks else primary
