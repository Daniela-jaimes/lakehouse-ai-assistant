
from langchain.chat_models import init_chat_model
from langchain_core.rate_limiters import InMemoryRateLimiter

from app.agent.loader import AgentSpec
from app.config import settings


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
):
    """Inicializa el modelo LLM con límite de solicitudes, max_tokens y API Key."""
    resolved_model = model or settings.llm_model or (spec.llm.model if spec else 'google_genai:gemini-2.5-flash')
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

    kwargs = {'max_tokens': resolved_max_tokens}

    if resolved_model.startswith('google_genai:') and settings.google_api_key:
        kwargs['google_api_key'] = settings.google_api_key
    elif resolved_model.startswith('groq:') and settings.groq_api_key:
        kwargs['api_key'] = settings.groq_api_key

    return init_chat_model(
        resolved_model,
        temperature=resolved_temp,
        rate_limiter=_limiter,
        **kwargs,
    )
