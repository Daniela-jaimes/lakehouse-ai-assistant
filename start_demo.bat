@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================================
echo   Lakehouse AI Assistant - Arranque rapido (Entrega 2 / 3)
echo ============================================================
echo.

docker info >nul 2>&1
if %errorlevel%==0 (
    echo [1/4] Docker Desktop activo. Liberando puerto 8000 si esta ocupado...
    docker stop trazagrafo-api >nul 2>&1

    echo [2/4] Levantando backend ^(8000^) y frontend ^(5173^) con Docker Compose...
    docker compose up -d
    if errorlevel 1 (
        echo [ERROR] Fallo docker compose up -d. Revisa Docker Desktop y el archivo .env.
        pause
        exit /b 1
    )

    echo [3/4] Esperando a que el backend despierte Neon ^(/health^)...
    set READY=0
    for /L %%i in (1,1,20) do (
        curl.exe -fsS http://127.0.0.1:5173/api/health >nul 2>&1
        if !errorlevel!==0 (
            set READY=1
            goto :docker_ready
        )
        timeout /t 2 /nobreak >nul
    )

:docker_ready
    echo.
    docker compose ps
    echo.
    if "!READY!"=="1" (
        echo [4/4] Todo listo y Neon despierto ^(HTTP 200 ok^).
    ) else (
        echo [AVISO] Contenedores arriba, pero /health tardo mas de 40s ^(revisa: docker compose logs backend^).
    )
    echo.
    echo   Swagger ^(API Entrega 2^):  http://localhost:8000/docs
    echo   Frontend ^(Interfaz web^): http://localhost:5173
    echo.
    echo   Prueba stream NDJSON ^(copia y pega en PowerShell^):
    echo   curl.exe -N -X POST http://127.0.0.1:8000/ask -H "Content-Type: application/json" -d "{\"question\": \"cuales son las 5   categorias  con mayores bentas netas\"}"
    echo.
    echo   Para detener todo al terminar: docker compose down
    echo ============================================================
    start "" http://localhost:8000/docs
    start "" http://localhost:5173
    pause
    exit /b 0
)

echo [AVISO] Docker Desktop no esta encendido.
echo Arrancando solo el backend local ^(Python 3.12 .venv^) en http://127.0.0.1:8000 ...
echo ^(Si quieres tambien el frontend, abre Docker Desktop y vuelve a ejecutar este .bat^)
echo.
if not exist "backend\.venv\Scripts\uvicorn.exe" (
    echo [ERROR] No se encontro backend\.venv\Scripts\uvicorn.exe
    pause
    exit /b 1
)
start "" http://127.0.0.1:8000/docs
cd /d "%~dp0backend"
".venv\Scripts\uvicorn.exe" app.main:app --host 127.0.0.1 --port 8000
pause
