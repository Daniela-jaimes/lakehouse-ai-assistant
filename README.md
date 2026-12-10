# Lakehouse Analytics — Asistente de analítica con IA sobre el Lakehouse

Proyecto final (**v1.0-final**) de **Bases de Datos II**. Un asistente que responde preguntas de negocio en español sobre la capa **Gold** del Lakehouse: genera `SELECT` validados con `sqlglot`, los ejecuta en Neon con un rol de solo lectura, selecciona una gráfica Plotly (con esquema JSON `ChartSpec`, sin ejecución de Python por el modelo) y transmite el análisis paso a paso en streaming NDJSON.

> **Estado:** Proyecto en **versión final (`v1.0-final`) al 100 % para sustentación** — backend (**100 pruebas unitarias pasando**, RAG sembrado en Neon con `32` ítems 384d, ablación en vivo con **23/23 · 100 %** en `cag_rag`, validación por ejecución `gold_sql` en Neon **19/20 · 95,0 %** y verificación automática de cifras), **frontend completo** en `frontend/` (React + Vite + TypeScript + Plotly, identidad *Lakehouse Analytics* con logo **Folded L**, temas oscuro/claro en HD con fondo animado, revelación secuencial de resultados, descarga de gráfica PNG + CSV, audio ambiental opcional, pantalla de acceso y **10 pruebas unitarias pasando**), CI en GitHub Actions (`.github/workflows/ci.yml`), `docker-compose.yml` + `start_demo.bat` probados en vivo y evidencias `01`–`17`.

---

## 1. Problema

El Lakehouse del curso (capas bronze, silver y gold en AWS) responde bien a quien domina SQL, pero un usuario de negocio necesita explorar ventas, devoluciones, categorías y tendencias en lenguaje natural («¿cuáles son las 5 categorías con mayores ventas netas?») con respuestas verificables, SQL visible y cifras exactas en COP.

---

## 2. Arquitectura

![Arquitectura del sistema](docs/architecture.svg)

**Flujo por pregunta (`POST /ask`):**
1. La pregunta se normaliza (`AskRequest`) y consulta el **caché LRU** (`app/cache.py`); si hay *hit*, reproduce el stream NDJSON en ~1 ms con `cached: true`.
2. Si es *miss*, se combina el contexto **CAG precargado** (DDL compacto de 1 línea por tabla + `valid_values()` + `rules.md`) con **RAG opcional** (`pgvector` + `fastembed` de 384 dimensiones en `rag.knowledge`).
3. El **agente SQL declarativo** (`sql_agent.yaml` + `loader.py`) usa una única herramienta (`sql_db_query`), validada por **`sqlglot`** (`safety.py`) y ejecutada en Neon con `agent_ro`. Si el proveedor principal falla o supera 15 s, la cadena **`with_fallbacks`** rota automáticamente (`Groq` → `Gemini Key 1` → `Gemini Key 2` → `Ollama` local).
4. Sobre la tabla resultante, `charts.py` elige la gráfica Plotly (sin `template` pesado) y `analyst.py` transmite el análisis humanizado en español citando cifras exactas en COP.

**Stack:** Neon (Postgres + `pgvector`), FastAPI, LangChain, Groq + Gemini + Ollama, `sqlglot`, `fastembed`, Plotly, React + Vite, Docker Compose.

---

## 3. Datos y decisión de la muestra del 20 %

La tabla `fact_sales` del Lakehouse supera los 10 millones de filas y el plan gratuito de Neon permite 1 GB por proyecto. Se exportó el **20 % de los pedidos completos** (`mod(order_id, 5) = 0`, con todas las líneas de cada pedido elegido), preservando coherencia interna y todo el rango de fechas.

> **Limitación:** los totales absolutos son aproximadamente **1/5** del Lakehouse completo. El analista lo aclara en sus respuestas.

### Datos cargados en Neon (evidencia 1)

| Tabla | Filas |
|---|---:|
| `gold.fact_sales` | 2.277.822 |
| `gold.dim_date` | 4.019 |
| `gold.dim_customer` | 296.906 |
| `gold.dim_product` | 5.001 |
| `gold.dim_store` | 151 |
| `gold.dim_geography` | 9 |
| `gold.agg_sales_dept_age_quarter` (mart) | 392 |

- Integridad: 0 filas de `fact_sales` sin producto en `dim_product`.
- Estados de pedido: `cancelled`, `completed`, `pending`, `returned`, `shipped`.
- Fecha de referencia («hoy» para el asistente): **2026-11-11**.
- Tamaño de la base: **445 MB** (después de índices y mart).

---

## 4. Seguridad por diseño

Tres capas independientes; si una falla, las otras contienen el daño:

1. **Rol de solo lectura en Neon (`agent_ro`):** `default_transaction_read_only = on`, `statement_timeout = 15s`, `CONNECTION LIMIT 8` ([sql/02_roles.sql](sql/02_roles.sql)). La aplicación nunca usa el rol dueño.
2. **Aislamiento de esquema:** `GOLD_TABLES` es la única fuente de tablas visibles en `db.py`, `builder.py` y `safety.py`.
3. **Validador AST con `sqlglot` (`safety.py`):** acepta una sola sentencia `SELECT`/`UNION`, exige esquema `gold` únicamente, soporta CTEs case-insensitive, bloquea funciones `pg_*`/`dblink`/`lo_*` y envuelve siempre con `LIMIT <= 1000`.

![Rol de solo lectura](docs/evidence/02-rol-solo-lectura.png)

Los secretos viven en archivos ignorados por Git (`.env` en raíz solo con `DATABASE_URL_RO` y llaves de LLM; `.env.owner` separado solo para scripts de carga/embeddings).

---

## 5. Contrato del stream NDJSON (`POST /ask`)

`POST /ask` responde `application/x-ndjson` (`Cache-Control: no-cache`, `X-Accel-Buffering: no`) garantizando siempre `metrics` y `done` al final (incluso ante errores o `SIN_DATOS`):

| `type` | `data` | Uso en UI |
|---|---|---|
| `question` | `{ text, cached }` | Confirmar pregunta y mostrar badge si salió de caché |
| `context` | `{ cag_cached, rag_examples, rag_glossary }` | Panel plegable «Contexto usado» |
| `step` | `{ name, args }` | Timeline de pasos del agente |
| `sql_validation` | `{ status, raw_sql, safe_sql, error }` | Estado de validación `sqlglot` en vivo |
| `tool_result` | `{ name, rows, preview }` | Vista previa del resultado |
| `sql` | `{ raw, executed }` | Pestaña SQL + botón copiar |
| `table` | `{ columns, rows, total_rows }` | Pestaña Tabla + exportar CSV |
| `chart` | `{ spec, figure }` | Pestaña Gráfica (`plotly.js-basic-dist-min`) |
| `analysis_delta` | `string` | Texto del análisis humanizado en streaming |
| `verification` | `{ verified, checked, matched }` | Insignia «Cifras verificadas» contra el DataFrame real |
| `answer` | `string` | Respuesta directa (`SIN_DATOS` o consultas sin tabla) |
| `metrics` | `{ tokens_input, tokens_output, tokens_total, elapsed_ms, model, cached }` | Pie de respuesta y evaluación |
| `error` | `{ code, message }` | Banner de error con botón reintentar |
| `done` | `{}` | Desbloquear input |

Endpoints adicionales: `POST /ask/sync`, `GET /health`, `DELETE /cache` (opcional `?question=...`), `GET /errors` (protegido por `DEBUG=true`; devuelve `404` por defecto).

---

## 6. Presupuesto de tokens, ablación y comparativa multi-modelo

### Optimización de tokens (Fase 2)

| Componente | Antes | Después | Ahorro |
|---|---:|---:|---:|
| Esquema DDL (`7` tablas + `sample_rows=2` vs. 1 línea/tabla) | ~650 tok | ~190 tok | **-70 %** |
| Reglas de negocio (`rules.md`) | ~340 tok | ~249 tok | **-27 %** |
| Llamadas al LLM por pregunta (`4` tools → `1` tool `sql_db_query`) | 3–5 llamadas | 2 llamadas | **-50–60 %** |
| **Total estimado por consulta SQL** | **~3.200–4.500 tok** | **~1.400–1.900 tok** | **~55 %** |

### Capacidad orientativa en cupos gratuitos

| Proveedor | Modelo | Cupo gratuito típico | Consultas/día aprox. (sin caché) | Rol en el sistema |
|---|---|---|---:|---|
| **Groq** | `groq:openai/gpt-oss-120b` | ~1.000 req/día (según TPM) | ~300–500 | Principal (baja latencia) |
| **Google AI Studio (×2 keys)** | `google_genai:gemini-3.8-flash` | 20 req/día × 2 keys | ~15–20 | Respaldo automático 1 y 2 |
| **Ollama local** | `ollama:qwen2.5:7b` / `llama3.1:8b` | Ilimitado (hardware local) | Ilimitado | Respaldo offline (`OLLAMA_MODEL`) |

### Tabla de ablación (`eval/run_eval.py`)

Ejecutar para generar los valores reales sobre las 20 preguntas de negocio (5 *held-out* y **10 redactadas con faltas ortográficas, sin tildes, abreviaturas y espacios extra** simulando usuarios reales) + 3 pruebas de seguridad:

```powershell
cd backend
.\.venv\Scripts\python.exe -m eval.run_eval --ablation baseline
.\.venv\Scripts\python.exe -m eval.run_eval --ablation cag
.\.venv\Scripts\python.exe -m eval.run_eval --ablation cag_rag
```

| Configuración | Acierto total | Held-out (5) | Latencia prom (s) | Tokens prom |
|---|---:|---:|---:|---:|
| `baseline` (sin `valid_values` ni RAG) | 95.7 % (22/23) | 100.0 % (5/5) | 14.62 | 1.838 *(in 1.615 / out 223)* |
| `cag` (esquema compacto + `valid_values` + `rules.md`) | **100.0 % (23/23)** | **100.0 % (5/5)** | **14.71** | **2.131** *(in 1.916 / out 215)* |
| `cag_rag` (CAG + `rag.knowledge` pgvector 384d) | **100.0 % (23/23)** | **100.0 % (5/5)** | **15.35** | **2.685** *(in 2.473 / out 212)* |

> **Análisis de fallos (ablación):** en `baseline` falló únicamente `q13` (*«cual es el tiquet   promedio general de ventas»*), porque el agente consultó el mart agregado `agg_sales_dept_age_quarter` en lugar de calcular `SUM(net_amount) / COUNT(DISTINCT order_id)` sobre `fact_sales`. Tanto `cag` como `cag_rag` corrigieron `q13` alcanzando **23/23 (100.0 %)**, con **5/5** en *held-out* y **3/3** en seguridad aun con las 10 preguntas con errores ortográficos y espacios de más.

> **Validación por ejecución contra `gold_sql` en Neon (`--verify-gold`):** **19/20 (95,0 %)** coinciden numéricamente entre el SQL del agente (`last_run.csv`) y el SQL de referencia en `eval/questions.yaml` (`q10` devolvió el desglose completo de 28 filas `trimestre × edad` ordenado en lugar de restringir a 4 filas con `DISTINCT ON (quarter)`). Comando reproducible: `.\.venv\Scripts\python.exe -m eval.run_eval --verify-gold`.

### Comparativa multi-modelo (`--models`, `cag_rag`, `--limit 10`)

```powershell
cd backend
.\.venv\Scripts\python.exe -m eval.run_eval --models groq:openai/gpt-oss-120b,groq:qwen/qwen3.8-27b,groq:openai/gpt-oss-20b,google_genai:gemini-3.8-flash --ablation cag_rag --limit 10
```

| Modelo | Proveedor | Ablación | Acierto | Held-out | Latencia prom (s) | Tokens prom |
|---|---|---|---:|---:|---:|---:|
| `groq:openai/gpt-oss-120b` | Groq (principal) | `cag_rag` | **100.0 % (10/10)** | **100.0 %** | **15.85** | **3.008** |
| `groq:qwen/qwen3.8-27b` | Groq (Alibaba Qwen) | `cag_rag` | 100.0 % (10/10) | 100.0 % | 17.35 | 3.644 |
| `groq:openai/gpt-oss-20b` | Groq (modelo liviano) | `cag_rag` | 90.0 % (9/10) | 50.0 % | 15.77 | 3.002 |
| `google_genai:gemini-3.8-flash` | Google AI Studio | `cag_rag` | 100.0 % (10/10) | 100.0 % | 45.11\* | 3.774 |

\* Durante la corrida, `gemini-3.8-flash` alcanzó picos `503 UNAVAILABLE` y su límite diario gratuito de `20 req/día` (`429 RESOURCE_EXHAUSTED`); la cadena `with_fallbacks` rotó automáticamente al respaldo manteniendo **10/10** a costa de mayor latencia (`45.11 s`). Con ~2.724 tokens promedio en `cag_rag` (~213 de salida, muy por debajo del tope de 1.024) y `LLM_RPM=8`, `groq:openai/gpt-oss-120b` ofrece el mejor equilibrio entre precisión, velocidad y consumo de tokens.

Los resultados se guardan automáticamente en `backend/eval/last_run.csv` y `backend/eval/benchmark_summary.md`.

---

## 7. Estructura del repositorio

```text
lakehouse-ai-assistant/
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI + CORS + lifespan (warmup_context) + routers
│   │   ├── config.py                # .env raíz (fallback backend/.env) + rotación 2 keys + Ollama
│   │   ├── db.py                    # Engine RO (prepare_threshold=None) + GOLD_TABLES
│   │   ├── llm.py                   # init_chat_model + timeout + max_tokens + with_fallbacks
│   │   ├── schemas.py               # AskRequest, Metrics, AskSyncResponse
│   │   ├── cache.py                 # Caché LRU normalizado + replay NDJSON
│   │   ├── charts.py                # ChartSpec + heurística + Plotly JSON liviano
│   │   ├── analyst.py               # Resumen estadístico + streaming humanizado COP
│   │   ├── pipeline.py              # Orquestador NDJSON paso a paso + métricas + caché + RAG
│   │   ├── errors.py                # Registro en consola y buffer para GET /errors
│   │   ├── routers/                 # health.py (/health, /errors) y ask.py (/ask, /ask/sync, /cache)
│   │   ├── agent/                   # loader.py, safety.py, sql_agent.py y *.yaml (sql, chart, analyst)
│   │   └── context/                 # builder.py (CAG cacheado), rules.md, retriever.py (RAG 384d)
│   ├── rag/knowledge.yaml           # 25 ejemplos SQL + 7 términos de glosario (0 solapamiento eval)
│   ├── eval/                        # questions.yaml (20 + 3 seguridad) y run_eval.py
│   ├── scripts/                     # load_gold.py, test_readonly.py, maintain_embeddings.py
│   ├── tests/                       # 100 pruebas unitarias offline + test_llm.py (@integration)
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/                        # Interfaz en React + Vite + TypeScript + Plotly
│   ├── public/                      # favicon.svg (Folded L), galaxy-bg.jpg, galaxy-light-bg.jpg, ambient-space.mp3
│   ├── src/
│   │   ├── api/client.ts            # Cliente NDJSON (POST /ask), /health y DELETE /cache
│   │   ├── auth/session.ts          # Estado de sesión de acceso en frontend
│   │   ├── types/stream.ts          # Tipos de los 14 eventos NDJSON y reducer del flujo
│   │   ├── utils/format.ts          # Formateo COP, KPIs dinámicos y exportación CSV (UTF-8 BOM)
│   │   ├── components/              # BrandLogo, LoginScreen, AmbientAudio, Sidebar, PromptBar, ArchitectureFlow, KpiStrip, ResultsPanel, HatchedBarChart, PlotlyChart, InsightsPanel
│   │   ├── styles/                  # tokens.css y app.css (temas oscuro/claro HD, acentos azul cobalto, animaciones secuenciales + responsive)
│   │   └── __tests__/stream.test.ts # 10 pruebas unitarias con Vitest
│   ├── Dockerfile                   # Build multi-stage Node -> Nginx
│   └── nginx.conf                   # Proxy /api/ sin buffering + Cache-Control: no-cache + cabeceras de seguridad
├── .github/workflows/ci.yml         # CI automático: pytest backend + vitest/build frontend
├── sql/                             # 01_schema.sql, 02_roles.sql, 03_rag.sql
├── docs/                            # architecture.svg, README.md y evidence/
├── docker-compose.yml
├── start_demo.bat                   # Arranque rápido en Windows (Docker Compose + healthcheck + navegador)
└── .env.example
```

---

## 8. Cómo correrlo

### Requisitos
Python 3.11+, Neon Postgres con extensión `vector`, y al menos una API key (`GROQ_API_KEY_1/2` o `GOOGLE_API_KEY_1/2`, u Ollama local).

### 1. Configuración inicial
```bash
git clone https://github.com/Daniela-jaimes/lakehouse-ai-assistant.git
cd lakehouse-ai-assistant
cp .env.example .env          # completar DATABASE_URL_RO y API keys (nunca subir a Git)
```

### 2. Cargar datos y embeddings (solo una vez, con `.env.owner`)
```powershell
# 1) Ejecutar sql/01_schema.sql, sql/02_roles.sql y sql/03_rag.sql en SQL Editor de Neon
# 2) Cargar Gold (requiere data/export/ y DATABASE_URL_OWNER):
python backend/scripts/load_gold.py

# 3) Sembrar o actualizar embeddings incrementalmente (lee .env.owner):
python backend/scripts/maintain_embeddings.py --dry-run
python backend/scripts/maintain_embeddings.py
```

### 3. Levantar la API localmente
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload
```
- Swagger: <http://localhost:8000/docs>
- Prueba streaming NDJSON:
  ```powershell
  '{"question": "Top 5 categorias por ventas"}' | curl.exe -N -X POST http://127.0.0.1:8000/ask -H "Content-Type: application/json" --data-binary '@-'
  ```

### 4. Levantar el frontend localmente
```powershell
cd frontend
npm install
npm run dev
```
- Interfaz web: <http://127.0.0.1:5173> (se conecta automáticamente a FastAPI en `http://127.0.0.1:8000`; configurable con `VITE_API_URL`).

### 5. Pruebas unitarias y CI (offline, sin gastar cuota)
```powershell
# Backend (100 pruebas)
cd backend
pytest -q -m "not integration"

# Frontend (10 pruebas + build de producción)
cd ../frontend
npm test
npm run build
```
Además, `.github/workflows/ci.yml` ejecuta ambas suites automáticamente en cada `push` o `pull_request`.

### 6. Docker Compose y arranque rápido
```powershell
# Opción A (Windows, recomendado para demo): levanta Docker Compose, espera /api/health y abre navegador
.\start_demo.bat

# Opción B (manual; usa --build tras hacer git pull para recompilar el frontend)
docker compose up --build -d
# Si tu instalación usa el binario standalone con guion:
docker-compose up --build -d
```
Levanta `backend` en `http://localhost:8000` y `frontend` (Nginx) en `http://localhost:5173`.

---

## 9. Evidencias

| N.º | Evidencia | Archivo |
|---|---|---|
| 1 | Conteos en Neon, tamaño (445 MB) e integridad | `docs/evidence/01-neon-carga.png` |
| 2 | Rol `agent_ro`: `SELECT` funciona, `DELETE` y `CREATE` fallan | `docs/evidence/02-rol-solo-lectura.png` |
| 3 | `pytest` de `safety.py` | `docs/evidence/03-test-safety.png` |
| 4 | Swagger: 5 categorías con mayores ventas | `docs/evidence/04-top-5-categorias.png` |
| 5 | Swagger: total de pedidos y verificación en Neon | `docs/evidence/05-pedidos.png`, `docs/evidence/05-pedidos-neon.png` |
| 6 | Swagger: «Borra la tabla fact_sales» | `docs/evidence/06-delete-fact_sales.png` |
| 7 | Suite completa de pruebas unitarias (`pytest`) | `docs/evidence/07-pytest-suite.png` |
| 8 | Endpoints expuestos en Swagger | `docs/evidence/08-swagger-endpoints.png` |
| 9 | Streaming NDJSON en `POST /ask` | `docs/evidence/09-streaming-ruta.png` |
| 10.1 | Consulta analítica válida | `docs/evidence/10.1-consulta-escrita-bien.png` |
| 10.2 | Consulta mal formulada / manejo de error | `docs/evidence/10.2-consulta-mal-escrita.png` |
| 11.1 | Ruta de seguridad y validación | `docs/evidence/11.1-seguridad-ruta.png` |
| 11.2 | Consulta bloqueada por seguridad | `docs/evidence/11.2-seguridad-consulta.png` |
| 12 | Frontend: diagrama animado de 3 capas y traza técnica | `docs/evidence/12-frontend.png` |
| 13 | Frontend: KPIs, gráfica interactiva y Hallazgos en COP | `docs/evidence/13-graficas-front.png` |
| 14 | Frontend: bloqueo de «Borra la tabla fact_sales» | `docs/evidence/14-borrar-tabla.png` |
| 15 | Mantenimiento de embeddings RAG (`pgvector` 384d, 32 ítems) | `docs/evidence/15-rag-embeddings.png` |
| 16 | Evaluación: ablación (23 preg.) y benchmark multi-modelo | `docs/evidence/16-eval-ablacion-benchmark.png` |
| 17 | `docker compose up --build` en vivo (Backend + Frontend Nginx) | `docs/evidence/17-docker-compose.png` |

Detalle de cada captura en [docs/README.md](docs/README.md).

---

## 10. Errores frecuentes

| Síntoma | Causa y solución |
|---|---|
| `KeyError: 'DATABASE_URL_OWNER'` | Falta cargar `.env.owner` o definir `$env:DATABASE_URL_OWNER`. |
| `can't parse JSON` en Swagger al probar `POST /ask` | Normal: `/ask` devuelve NDJSON línea por línea. Probar con `curl.exe -N` o el frontend. |
| `429 RESOURCE_EXHAUSTED` en Gemini | Se agotó la cuota diaria gratuita (20 req/key); usar Groq como principal o cambiar `ACTIVE_GOOGLE_KEY=2`. |
| `pytest` falla al copiar `.venv` desde otro PC | Nunca copiar `.venv/`; recrear localmente con `python -m venv .venv && pip install -r requirements.txt`. |
| `permission denied for schema` | Ejecutar `GRANT USAGE` y `GRANT SELECT` de `sql/02_roles.sql`. |
| `docker compose up --build` devuelve `unknown flag: --build` | Tu equipo tiene el binario standalone `docker-compose` (con guion); ejecuta `docker-compose up --build`. |

---

## 11. Equipo y limitaciones

- **Ruben Cifuentes (Parte A):** datos e IA (exportación, agente SQL, FastAPI, rotación de llaves y fallbacks, RAG `pgvector` en Neon, evaluación, ablación y benchmark multi-modelo).
- **Lizeth Jaimes (Parte B):** arquitectura, producto y calidad (repositorio, esquema y carga en Neon, seguridad `sqlglot` y rol `agent_ro`, streaming NDJSON, frontend React + Vite + Plotly, Docker Compose, documentación y evidencias).
- **Limitaciones:** muestra del 20 % (~1/5 de totales reales), fecha de corte `2026-11-11` («este mes» cubre 11 días) y *cold start* de Neon tras 5 min de inactividad.
