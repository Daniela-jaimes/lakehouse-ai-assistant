from app.config import Settings, resolve_env_file, settings


def test_resolve_env_prefers_root_over_backend(tmp_path):
    backend_dir = tmp_path / 'backend'
    backend_dir.mkdir()
    root_env = tmp_path / '.env'
    backend_env = backend_dir / '.env'
    root_env.write_text('DATABASE_URL_RO=postgresql+psycopg://root\n', encoding='utf-8')
    backend_env.write_text('DATABASE_URL_RO=postgresql+psycopg://backend\n', encoding='utf-8')

    assert resolve_env_file(backend_dir) == root_env


def test_resolve_env_falls_back_to_backend_when_root_missing(tmp_path):
    backend_dir = tmp_path / 'backend'
    backend_dir.mkdir()
    backend_env = backend_dir / '.env'
    backend_env.write_text('DATABASE_URL_RO=postgresql+psycopg://backend\n', encoding='utf-8')

    assert resolve_env_file(backend_dir) == backend_env


def test_google_key_rotation_and_default_model():
    s1 = Settings(
        _env_file=None,
        database_url_ro='postgresql+psycopg://u:p@h/db',
        active_google_key=1,
        google_api_key_1='key-one',
        google_api_key_2='key-two',
    )
    s2 = Settings(
        _env_file=None,
        database_url_ro='postgresql+psycopg://u:p@h/db',
        active_google_key=2,
        google_api_key_1='key-one',
        google_api_key_2='key-two',
    )

    assert s1.llm_model == 'groq:openai/gpt-oss-120b'
    assert s1.google_api_key == 'key-one'
    assert s2.google_api_key == 'key-two'


def test_groq_key_rotation_and_fallback():
    s1 = Settings(
        _env_file=None,
        database_url_ro='postgresql+psycopg://u:p@h/db',
        active_groq_key=1,
        groq_api_key_1='gsk_one',
        groq_api_key_2='gsk_two',
    )
    s2 = Settings(
        _env_file=None,
        database_url_ro='postgresql+psycopg://u:p@h/db',
        active_groq_key=2,
        groq_api_key_1='gsk_one',
        groq_api_key_2='gsk_two',
    )
    s_fallback = Settings(
        _env_file=None,
        database_url_ro='postgresql+psycopg://u:p@h/db',
        active_groq_key=2,
        groq_api_key_1='gsk_one',
        groq_api_key_2='',
    )

    assert s1.groq_api_key == 'gsk_one'
    assert s2.groq_api_key == 'gsk_two'
    assert s_fallback.groq_api_key == 'gsk_one'


def test_active_env_loads_ro_url_and_provider_key():
    assert settings.database_url_ro.startswith('postgresql+psycopg://')
    assert settings.active_google_key in (1, 2)
    assert settings.active_groq_key in (1, 2)
    assert settings.google_api_key or settings.groq_api_key
