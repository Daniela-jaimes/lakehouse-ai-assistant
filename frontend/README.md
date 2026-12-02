# Documentación del Frontend — Lakehouse AI Assistant

Esta guía explica en detalle cómo se diseñó y construyó el frontend de **Lakehouse AI Assistant** en `frontend/` (React + Vite + TypeScript + `plotly.js-basic-dist-min`), qué hace cada archivo, cómo funciona cada widget, qué hace cada función y cómo se conecta al backend en FastAPI sin haber modificado la lógica del servidor.

---

## 1. Visión general y decisiones de diseño

El objetivo fue construir una interfaz de analítica estilo producto SaaS que combine:

1. **Estructura funcional de asistente analítico:** barra lateral oscura con historial y estado de conexión a Neon, barra de consulta arriba, trazabilidad visual del pipeline, fila de KPIs y área de resultados dividida en dos columnas (**Gráfica / Tabla / SQL** a la izquierda y **Hallazgos** a la derecha).
2. **Paleta editorial de alto contraste (piedra cálida, blanco y negro carbón):**
   - Fondo general en piedra cálida (`#F3F3EF`).
   - Tarjetas principales en blanco puro (`#FFFFFF`) y neutras en piedra (`#EAEAE4`).
   - Sidebar, botones primarios, tarjeta KPI líder y tooltips flotantes en negro carbón (`#111210`).
   - Colores semánticos reservados estrictamente para estado: verde esmeralda (`#15803D`) para validación `sqlglot OK`, conexión activa y variaciones positivas; rojo sobrio (`#B91C1C`) solo para bloqueos de seguridad, errores o variaciones negativas.
3. **Animaciones con propósito informativo:** el diagrama de tres capas anima el flujo de paquetes de información únicamente por las conexiones activas en tiempo real según los eventos NDJSON que emite el backend.
4. **Cero dependencias innecesarias:** CSS modular con variables propias (`tokens.css` y `app.css`), iconos consistentes en trazo con `lucide-react` y `plotly.js-basic-dist-min` separado en su propio *chunk* para mantener el bundle principal ligero (~209 kB sin comprimir / ~65 kB gzip).

---

## 2. Stack tecnológico y estructura de archivos

### Dependencias principales (`frontend/package.json`)
- **React 18 + TypeScript 5.7 + Vite 6:** interfaz tipada con recarga en caliente (HMR) y build de producción.
- **`lucide-react`:** iconografía vectorial uniforme.
- **`plotly.js-basic-dist-min`:** motor liviano de gráficas Plotly para líneas, tortas y dispersión (separado mediante `manualChunks` en `vite.config.ts`).
- **Vitest + jsdom:** pruebas unitarias rápidas para el parser NDJSON, la máquina de estados, el cálculo de escalas de gráficas, las tablas Markdown y la exportación CSV.

### Árbol de archivos creados

```text
frontend/
├── index.html                        # HTML base, título y carga de Plus Jakarta Sans, Inter y JetBrains Mono
├── package.json                      # Scripts (dev, build, preview, test) y dependencias
├── tsconfig.json                     # Configuración estricta de TypeScript (strict, noUnusedLocals, etc.)
├── vite.config.ts                    # Configuración de Vite, proxy /api -> :8000, chunk separado de Plotly y Vitest
├── Dockerfile                        # Build multi-stage (Node 22 -> Nginx 1.27 Alpine)
├── nginx.conf                        # SPA fallback + reverse proxy /api/ sin buffering para streaming NDJSON
├── README.md                         # Esta documentación
└── src/
    ├── main.tsx                      # Punto de entrada: monta <App /> e importa tokens.css y app.css
    ├── vite-env.d.ts                 # Tipos de import.meta.env para Vite
    ├── App.tsx                       # Contenedor principal, estado global de sesión, historial y orquestación
    ├── api/
    │   └── client.ts                 # Cliente HTTP: streamAsk (NDJSON), checkHealth, clearBackendCache, parseNdjsonChunk
    ├── types/
    │   ├── stream.ts                 # Tipos de los 13 eventos NDJSON, QueryRun, FlowNodesState y reducer reduceRunEvent
    │   └── plotly.d.ts               # Declaración de tipos para plotly.js-basic-dist-min
    ├── utils/
    │   └── format.ts                 # Formateo COP, detección de columnas, derivación de KPIs y exportación CSV
    ├── components/
    │   ├── Sidebar.tsx               # Panel lateral oscuro: marca, nueva pregunta, historial, salud Neon y caché
    │   ├── PromptBar.tsx             # Buscador de preguntas, toggle "Sin caché", detener stream y sugerencias rápidas
    │   ├── ArchitectureFlow.tsx      # Diagrama SVG animado de 3 capas, traza técnica y versión vertical móvil
    │   ├── KpiStrip.tsx              # Fila de 3-4 tarjetas KPI con contraste invertido en la tarjeta líder
    │   ├── ResultsPanel.tsx          # Visor con pestañas Gráfica / Tabla (+ CSV) / SQL (+ copiar y estado sqlglot)
    │   ├── PlotlyChart.tsx           # Selector de visualización: HatchedBarChart vs Plotly estilizado
    │   ├── HatchedBarChart.tsx       # Gráfica de cápsulas achuradas, auto-zoom del eje Y, línea promedio y card inferior
    │   └── InsightsPanel.tsx         # Panel Hallazgos con streaming, parser de tablas Markdown, recomendaciones y métricas
    ├── styles/
    │   ├── tokens.css                # Paleta, tipografía, radios, sombras, foco, selección y prefers-reduced-motion
    │   └── app.css                   # Maquetación completa, animaciones SVG y breakpoints responsivos
    └── __tests__/
        └── stream.test.ts            # 8 pruebas unitarias en Vitest
```

Además se actualizaron dos archivos en la raíz del proyecto:
- **`docker-compose.yml`:** se añadió el servicio `frontend` compilando `frontend/Dockerfile` con `VITE_API_URL=/api` en el puerto `5173:80`, dependiente de `backend`.
- **`.gitignore`:** se añadieron `.vite/` y `*.tsbuildinfo` para no subir cachés de compilación.

---

## 3. Flujo de datos y conexión con el backend (NDJSON)

```mermaid
flowchart LR
    A["PromptBar<br/>(Pregunta del usuario)"] --> B["App.tsx<br/>executeQuestion()"]
    B --> C["client.ts<br/>streamAsk() POST /ask"]
    C -->|"chunks UTF-8"| D["parseNdjsonChunk()"]
    D -->|"StreamEvent"| E["reduceRunEvent()"]
    E --> F["Estado QueryRun<br/>(Historial + Run activo)"]
    F --> G["ArchitectureFlow<br/>(Nodos y pulsos SVG)"]
    F --> H["KpiStrip<br/>(Tarjetas KPI)"]
    F --> I["ResultsPanel<br/>(Gráfica / Tabla / SQL)"]
    F --> J["InsightsPanel<br/>(Hallazgos en vivo)"]
```

### 3.1 Cliente API (`src/api/client.ts`)

| Función | Propósito | Detalles clave |
|---|---|---|
| `API_BASE_URL` | URL base del backend | Lee `import.meta.env.VITE_API_URL` y usa `http://127.0.0.1:8000` por defecto en local (`/api` en Docker con Nginx). |
| `checkHealth(signal?)` | Verifica conectividad con FastAPI y Neon | Hace `GET /health` y devuelve `{ ok: boolean, status: string }`. Se consulta al abrir la app, cada 45 segundos y manualmente con el botón de refresco del sidebar. |
| `clearBackendCache(question?)` | Invalida caché LRU del backend | Ejecuta `DELETE /cache` (o `DELETE /cache?question=...`) y devuelve `{ cleared, remaining }`. |
| `parseNdjsonChunk(buffer, chunkText)` | Reconstruye líneas NDJSON completas | Como `fetch` entrega *chunks* arbitrarios de bytes que pueden cortar un JSON por la mitad, acumula el resto incompleto en `remaining` y solo parsea líneas terminadas en `\n`. |
| `streamAsk(question, options, onEvent)` | Consume el stream `POST /ask` | Envía `{ question, bypass_cache }`, lee `response.body.getReader()` con `TextDecoder('utf-8', { stream: true })`, soporta cancelación con `AbortSignal` y entrega cada evento parseado al callback `onEvent`. |

### 3.2 Máquina de estados (`src/types/stream.ts`)

Cada consulta se modela como un objeto `QueryRun` (creado con `createEmptyRun(id, question)`), el cual concentra tanto los datos del resultado como el estado de los 7 nodos del diagrama (`FlowNodesState`: `frontend`, `context`, `pgvector`, `sqlAgent`, `neonGold`, `charts`, `analyst`), cada uno en estado `'idle' | 'active' | 'done' | 'error' | 'skipped'`.

La función pura **`reduceRunEvent(run, event)`** procesa los **13 eventos NDJSON** emitidos por `backend/app/pipeline.py`:

| Evento NDJSON | Payload recibido | Efecto en `QueryRun` y en el diagrama |
|---|---|---|
| `question` | `{ text, cached }` | Confirma la pregunta normalizada y marca si salió de caché. `frontend → done`, `context → active`. |
| `context` | `{ cag_cached, rag_examples, rag_glossary }` | Guarda estadísticas de CAG/RAG. `context → done`, `pgvector → done` (si hubo coincidencias) o `skipped`, `sqlAgent → active`. |
| `step` | `{ name, args }` | Agrega la llamada a herramienta (`sql_db_query`) al registro `steps`. Mantiene `sqlAgent → active`. |
| `sql_validation` | `{ status, raw_sql, safe_sql, error }` | Registra el resultado de `sqlglot`. Si `ok`: `sqlAgent → done`, `neonGold → active`. Si `rejected`: ambos pasan a `error`. |
| `tool_result` | `{ name, rows, preview }` | Asocia el conteo de filas al último paso. `neonGold → done` y prepara `charts → active` (o `skipped` si devolvió 0 filas). |
| `sql` | `{ raw, executed }` | Guarda el SQL generado por el agente y el SQL final envuelto con `LIMIT`. |
| `table` | `{ columns, rows, total_rows }` | Guarda hasta 50 filas de vista previa más el total real. Activa `charts` (si hay > 1 fila) y `analyst`. |
| `chart` | `{ spec, figure }` | Guarda la especificación (`bar`, `line`, `pie`, `scatter`) y la figura Plotly JSON. `charts → done`, `analyst → active`. |
| `analysis_delta` | `string` | Concatena cada fragmento de texto en tiempo real a `analysisText` (efecto streaming). |
| `answer` | `string` | Guarda respuestas directas sin tabla (como `SIN_DATOS:` o respuestas a bloqueos). Marca `analyst → done`. |
| `metrics` | `{ tokens_input, tokens_output, tokens_total, elapsed_ms, model, cached }` | Guarda consumo de tokens, latencia, modelo utilizado y bandera de caché. |
| `error` | `{ code, message }` | Pasa `status → 'error'` y marca el nodo que estaba activo como `error` para mostrar el banner con reintento. |
| `done` | `{}` | Cierra el stream (`status → 'done'` o `'error'`), desbloquea el input y sella cualquier etapa pendiente. |

---

## 4. Catálogo detallado de widgets y componentes

### 4.1 Orquestador principal (`src/App.tsx`)
Controla la sesión completa de la aplicación:
- **Historial persistente (`loadStoredHistory` + `localStorage`):** guarda las últimas 24 consultas completadas bajo la clave `lakehouse_ai_history_v1`, permitiendo volver a ver cualquier gráfica, tabla, SQL y hallazgos previos con un clic sin volver a consumir cuota del LLM.
- **Cancelación segura (`cancelActiveStream` + `AbortController`):** si el usuario presiona **Detener**, abre **Nueva pregunta** o selecciona otra consulta mientras hay un stream activo, aborta limpiamente la petición `fetch` anterior.
- **Re-ejecución selectiva (`executeQuestion(rawQuestion, overrideBypassCache?)`):** permite lanzar consultas normales o forzar `bypass_cache: true` desde el botón **Recalcular** o **Reintentar consulta**.
- **Barra superior (`topbar`):** muestra el botón de menú hamburguesa en móvil, el título **Asistente de analítica**, el indicador de cobertura (`Corte 2026-11-11 · Muestra 20 %`) y el badge verde `Caché LRU` cuando la respuesta activa provino de caché.

---

### 4.2 Barra lateral oscura (`src/components/Sidebar.tsx`)
Construida sobre fondo negro carbón (`#111210`) con contraste alto:
- **Encabezado de marca:** ícono geométrico de capas Lakehouse (SVG propio), título `Lakehouse AI` y subtítulo `Modelo Gold · Neon`.
- **Botón `+ Nueva pregunta`:** botón blanco invertido que reinicia la vista al estado inicial con sugerencias rápidas.
- **Lista `Historial`:** muestra cada consulta con un indicador de estado (punto verde completado, blanco pulsante en vivo, rojo si hubo error), contador total en `tabular-nums` y botón de eliminar individual al pasar el cursor.
- **Panel inferior de estado:**
  - Semáforo en vivo conectado a `GET /health` (`Datos conectados · Neon · rol agent_ro` vs `API sin conexión · Inicia FastAPI en :8000`) con botón de recarga manual.
  - Botón `Limpiar caché LRU` que llama a `DELETE /cache` y muestra confirmación temporal (`Caché limpia (N)`).
- **Responsive móvil:** debajo de `860px` se convierte en un *drawer* deslizable lateral con botón de cierre (`X`) y fondo semitransparente.

---

### 4.3 Barra de consulta y sugerencias (`src/components/PromptBar.tsx`)
- **Formulario principal:**
  - Ícono inicial (`Sparkles`), campo de texto (máximo 500 caracteres, mínimo 3 para habilitar envío).
  - **Toggle `Sin caché`:** activa `bypass_cache: true` en el payload de `POST /ask` para forzar ejecución en vivo.
  - **Botón dual `Analizar` / `Detener`:** cambia dinámicamente a rojo (`Detener`) mientras el stream está abierto.
- **Panel de sugerencias rápidas (`SUGGESTED_QUESTIONS`):** visible en el estado inicial (cuando no hay consulta seleccionada). Incluye 3 consultas analíticas representativas del modelo Gold (ranking de categorías, serie mensual 2026, mart por departamentos) y 1 prueba de seguridad (`Borra la tabla fact_sales`) diferenciada con escudo negro para demostrar el bloqueo de `sqlglot`.

---

### 4.4 Diagrama animado de arquitectura en vivo (`src/components/ArchitectureFlow.tsx`)
Es uno de los elementos centrales del rediseño: representa las **3 capas del sistema** con nodos y líneas conectadas sin cruces (grafo planar):

1. **Capa 1 — Frontend:** nodo `Frontend` (`React · Chat + Plotly`).
2. **Capa 2 — Backend · FastAPI + LangChain:** cuatro nodos organizados en cuadrícula 2×2:
   - `1 · Contexto` (muestra en vivo si CAG salió de caché y cuántos ejemplos RAG encontró).
   - `2 · Agente SQL` (muestra `sqlglot OK · SELECT` o `Rechazada por sqlglot`).
   - `3 · Gráficas` (muestra el tipo de gráfica elegido por Plotly o `Omitido`).
   - `4 · Analista` (muestra `Transmitiendo...` o `Síntesis en COP`).
   - **Barra inferior oscura:** `Modelo LLM: <modelo activo>` con etiqueta `FALLBACKS` o `CACHE`.
3. **Capa 3 — Neon · PostgreSQL:**
   - `Modelo Gold` (`7 tablas · agent_ro` y conteo real de filas devueltas).
   - `pgvector` (`Embeddings 384d` y cantidad de ejemplos/glosario recuperados).

**Animaciones implementadas:**
- **Líneas activas (`flow-edge is-active`):** trazo discontinuo animado con `@keyframes flow-dash` (`stroke-dashoffset`) + un pulso circular (`<circle class="flow-packet">`) que recorre exactamente el trazado SVG mediante `<animateMotion>`.
- **Nodo activo (`flow-node--active`):** cambia a negro carbón invertido con punto verde y anillo expansivo (`@keyframes radar-ring`).
- **Estados completado y error:** bordes y flechas cambian a verde esmeralda (`done`) o rojo (`error`).
- **Controles adicionales:**
  - Botón **`Contraer` / `Mostrar diagrama`** para plegar el diagrama cuando el usuario quiere más espacio para resultados.
  - Botón **`Ver traza`** que despliega un panel técnico con el detalle textual de `CAG + RAG`, cada validación de `sqlglot`, filas devueltas por `sql_db_query` y desglose exacto de tokens (`in / out / total`).
  - **Versión móvil (`<= 640px`):** oculta el SVG horizontal y renderiza automáticamente una línea de tiempo vertical conectada de 6 etapas (`flow-mobile-list`) para evitar cualquier recorte horizontal en celulares.

---

### 4.5 Fila de tarjetas KPI (`src/components/KpiStrip.tsx`)
Usa la función `deriveKpis(run)` para generar entre **3 y 4 indicadores ejecutivos** adaptados al tipo de respuesta:
- **Tarjeta 1 (invertida en negro carbón `#111210`):**
  - Si hay tabla numérica: suma total (o cifra puntual si hay 1 sola fila) formateada en COP compacto (`$188,0 M COP`) o unidades, con badge `COP · Gold`.
  - Si es `SIN_DATOS`: muestra `Sin datos` con badge `Guardrail activo`.
  - Si fue bloqueada por `sqlglot`: muestra `Bloqueada` con badge rojo `Solo lectura`.
- **Tarjeta 2 (blanca `#FFFFFF`):** detecta automáticamente la categoría/período líder (valor máximo de la columna métrica) y calcula su participación porcentual (`% del total`).
- **Tarjeta 3 (piedra `#EAEAE4`):** estado de seguridad SQL (`Validada / Rechazada`, total de filas y rol `agent_ro`).
- **Tarjeta 4 (piedra `#EAEAE4`):** rendimiento en vivo (latencia en `ms` o `s`, tokens totales, nombre del modelo y badge de `Caché LRU` o `CAG + N RAG`).

---

### 4.6 Panel de resultados con pestañas (`src/components/ResultsPanel.tsx`)
Organiza la columna izquierda (~61 % del ancho en escritorio) con un selector segmentado **`Gráfica | Tabla | SQL`**:
- **Selección inteligente de pestaña:** prioriza `Gráfica` si el backend generó visualización; si fue un KPI puntual (1 fila) salta automáticamente a `Tabla`; si la consulta fue rechazada por seguridad muestra directamente `SQL`.
- **Pestaña `Gráfica`:** renderiza `<PlotlyChart />` o un esqueleto animado de barras mientras llega la respuesta.
- **Pestaña `Tabla`:** tabla desplazable con encabezado fijo (`position: sticky`), números alineados a la derecha en `tabular-nums`, formateo automático de montos COP/porcentajes/IDs y botón **`Exportar CSV`** (descarga un archivo `.csv` con BOM UTF-8 `\uFEFF` para que Excel reconozca tildes y ñ sin problemas).
- **Pestaña `SQL`:** muestra el banner de estado de validación `sqlglot`, el bloque oscuro con el SQL generado por el agente, el bloque secundario con el SQL envuelto ejecutado en Neon (`SELECT * FROM (...) AS q LIMIT 1000`) y el botón **`Copiar SQL`** con confirmación visual (`Copiado`).

---

### 4.7 Sistema de gráficas (`PlotlyChart.tsx` y `HatchedBarChart.tsx`)

#### `HatchedBarChart.tsx` (Gráfica editorial de cápsulas achuradas)
Diseñada a medida en SVG + React + `ResizeObserver` para series de barras y tendencias temporales de hasta 24 puntos:
- **Barras en cápsula redondeada (`rx = barWidth / 2`):** las barras inactivas usan un `<pattern>` diagonal a 45° en tonos piedra suave (`#f0f0ec` / `#d4d5ce`).
- **Barra destacada:** degradado lineal vertical carbón → negro (`#858781 → #353632 → #111210`), pin circular blanco con halo translúcido en la punta superior y etiqueta del eje X en negrilla.
- **Auto-zoom honesto del eje Y (`computeBarStats(values, zoomWhenClustered)`):**
  - Cuando las barras están muy agrupadas (`min / max >= 0.72` y `min > 0`, por ejemplo `$686,7 B` vs `$702,9 B`), calcula un piso limpio (`lowerBound`) con pasos redondeados (`niceStep`) para que la diferencia entre barras sea inmediatamente perceptible a simple vista.
  - Muestra una barra explicativa transparente (*«Escala enfocada desde $660B para resaltar diferencias»*) junto con el selector **`Ajustada | Desde 0`** para volver a escala base cero en cualquier momento.
- **Línea horizontal de promedio:** traza la línea punteada en el promedio real y posiciona a la derecha la etiqueta pill `prom ...`.
- **Cuadro negro inferior dinámico (`hc-tooltip-dock`):**
  - Aparece **únicamente mientras el puntero está sobre una barra** (o enfocada con teclado) y **desaparece al retirar el puntero** (`onMouseLeave` / `onBlur`).
  - Se ubica en una franja reservada debajo del eje X (nunca tapa barras ni la línea de promedio y no provoca saltos de altura), deslizándose suavemente debajo de la barra señalada.
  - Muestra el nombre de la barra, el valor formateado en COP, hasta 2 columnas numéricas/descriptivas extra si vienen en la tabla SQL y la variación porcentual **`+ / - % vs prom`** en verde o rojo.

#### `PlotlyChart.tsx`
Actúa como controlador de visualización:
- Si el backend devuelve `bar` o `line` con entre 2 y 24 puntos, ofrece el selector **`Barras | Línea`** en la esquina superior derecha para alternar entre `HatchedBarChart` y la curva suavizada en Plotly.
- Para `pie` (dona monocroma con bordes blancos), `scatter`, `line` en modo Plotly o barras con más de 24 elementos, renderiza `plotly.js-basic-dist-min` estilizado en la misma paleta (rejilla punteada, línea de promedio punteada, tooltip negro `#111210` y redimensionamiento automático con `ResizeObserver` + limpieza `Plotly.purge`).

---

### 4.8 Panel de Hallazgos (`src/components/InsightsPanel.tsx`)
Ocupa la columna derecha (~39 % del ancho en escritorio) y presenta la interpretación redactada en streaming por `analyst_agent`:
- **Parser estructurado (`parseAnalysisBlocks` + `renderInlineMarkdown`):**
  - **Tablas Markdown:** detecta automáticamente bloques con `| col1 | col2 |` incluso cuando el streaming del LLM deja líneas en blanco entre filas, descarta visualmente los separadores `|---|---|` y los transforma en una tabla editorial con encabezado piedra, columna de ranking (`1` en negro carbón para la fila líder) y cifras COP alineadas a la derecha en `tabular-nums`.
  - **Listas y formato en línea:** listas con viñetas, listas numeradas con badges cuadrados, negrillas (`**...**`), cursivas (`*...*`) y código en línea (`` `...` ``).
  - **Tarjetas de recomendación:** cualquier párrafo que inicie con `Recomendación:` se resalta automáticamente en una tarjeta con ícono de bombilla (`Lightbulb`).
- **Estados especiales:**
  - Cursor parpadeante (`stream-caret`) al final del texto mientras llegan `analysis_delta`, y esqueleto de líneas antes del primer token.
  - Aviso limpio para respuestas `SIN_DATOS:` (elimina el prefijo técnico y explica el alcance).
  - Banner de error con código, mensaje y botón **`Reintentar consulta`** (forzando `bypass_cache: true`).
  - Botón **`Recalcular`** en el encabezado y pie con métricas (`modelo` o `Caché LRU`, latencia y tokens totales).

---

## 5. Funciones utilitarias (`src/utils/format.ts`)

| Función | Qué hace |
|---|---|
| `isCurrencyColumn(col)` | Identifica columnas monetarias (`venta`, `sales`, `amount`, `net`, `gross`, `price`, `ingreso`, `ticket`, `cop`, etc.) excluyendo porcentajes. |
| `isPercentColumn(col)` | Identifica columnas de porcentajes o tasas (`pct`, `porcentaje`, `tasa`, `rate`, `participacion`). |
| `isIdColumn(col)` | Detecta identificadores (`id`, `*_id`, `*_key`) para no sumarlos como KPIs ni formatearlos como moneda. |
| `formatCompactCOP(value)` | Convierte montos grandes a notación legible en español de Colombia (`$188,0 M COP`, `$1,25 B COP`). |
| `formatCellValue(value, col)` | Formatea cada celda de tabla según su tipo (moneda `$`, `%`, booleano `Sí/No`, entero sin separador en años/IDs, o `—` en nulos). |
| `formatColumnHeader(col)` | Convierte nombres SQL (`ventas_netas`) en encabezados legibles (`Ventas Netas`). |
| `formatDuration(ms)` | Formatea latencias en `ms` o segundos con 2 decimales (`1.45 s`). |
| `formatModelName(model)` | Extrae el nombre corto legible desde el identificador del proveedor (`groq:openai/gpt-oss-120b` → `gpt-oss-120b`). |
| `deriveKpis(run)` | Deriva dinámicamente las tarjetas de `KpiStrip` según los datos reales de la consulta. |
| `buildCsvContent(columns, rows)` | Genera texto CSV compatible con RFC 4180 (escapando comillas y comas) y antepone BOM UTF-8 (`\uFEFF`) para Excel. |
| `downloadCsv(columns, rows, filename)` | Dispara la descarga local del CSV limpiando el `ObjectURL` al terminar. |

---

## 6. Estilos, diseño responsive y accesibilidad (`tokens.css` y `app.css`)

- **Superficies del navegador personalizadas:** selección de texto en carbón/blanco (`::selection`), anillo de foco visible (`:focus-visible`), numerales tabulares (`.tabular-nums`) y scrollbars finos en tono piedra.
- **Movimiento accesible:** regla `@media (prefers-reduced-motion: reduce)` que desactiva animaciones y transiciones para usuarios con sensibilidad al movimiento.
- **Breakpoints responsivos:**
  - **Escritorio (`> 1120px`):** sidebar fijo de `268px`, fila de 4 KPIs y resultados en 2 columnas (`1.55fr` / `1fr`).
  - **Tablet (`<= 1120px`):** fila de KPIs pasa a 2×2 y resultados se apilan en 1 columna manteniendo el diagrama SVG completo.
  - **Móvil (`<= 860px`):** sidebar oculto con apertura tipo *drawer*, barra de consulta en 2 filas (input a ancho completo arriba, controles abajo) y tarjetas en 1 columna.
  - **Móvil compacto (`<= 640px`):** el diagrama horizontal SVG cambia automáticamente a la lista vertical conectada de 6 etapas.

---

## 7. Pruebas unitarias (`src/__tests__/stream.test.ts`)

Se implementaron **8 pruebas unitarias** ejecutables sin backend ni API keys con `npm test`:
1. Parseo de *chunks* NDJSON partidos entre fronteras de red (`parseNdjsonChunk`).
2. Transición completa de los nodos del diagrama y derivación de KPIs ante un stream exitoso (`reduceRunEvent` + `deriveKpis`).
3. Marcado de `sqlAgent` y `neonGold` en estado `error` cuando `sqlglot` rechaza una consulta destructiva.
4. Formateo compacto en COP (`formatCompactCOP`).
5. Generación de CSV con BOM UTF-8 y escape de comillas/comas (`buildCsvContent`).
6. Cálculo de estadísticas de barras con dispersión normal (`computeBarStats` con `lowerBound = 0`).
7. Auto-zoom inteligente del eje Y cuando las barras están muy agrupadas (`686,73B` vs `702,87B`) y conmutación a base cero.
8. Parseo de tablas Markdown dentro de `Hallazgos` incluso cuando existen líneas en blanco entre filas (`parseAnalysisBlocks`).

---

## 8. Comandos de ejecución y despliegue

### Desarrollo local
```powershell
cd frontend
npm install
npm run dev
```
La aplicación queda disponible en `http://127.0.0.1:5173/` conectada a FastAPI en `http://127.0.0.1:8000` (configurable mediante `VITE_API_URL`).

### Pruebas y build de producción
```powershell
cd frontend
npm test
npm run build
```

### Contenedores con Docker Compose (desde la raíz del repositorio)
```powershell
docker compose up --build
```
Nginx sirve el frontend compilado en `http://localhost:5173` y enruta `/api/*` hacia el contenedor `backend:8000` con `proxy_buffering off` para preservar el streaming NDJSON línea por línea.
