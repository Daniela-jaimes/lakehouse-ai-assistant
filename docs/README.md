# Evidencias

Evidencias de cada fase del proyecto **Lakehouse Analytics (Asistente de analítica con IA sobre el Lakehouse — `v1.0-final`)**: datos en Neon, seguridad, API FastAPI, streaming NDJSON y frontend React.

---

**1. Conteos, tamaño e integridad en Neon**

![Conteos, tamaño e integridad en Neon](./evidence/01-neon-carga.png)

**2. Rol de solo lectura `agent_ro`**

![Rol de solo lectura agent_ro](./evidence/02-rol-solo-lectura.png)

**3. Pruebas del validador SQL (`pytest` sobre `safety.py`)**

![Pruebas del validador SQL](./evidence/03-test-safety.png)

**4. Agente SQL: 5 categorías con mayores ventas**

![Agente SQL: 5 categorías con mayores ventas](./evidence/04-top-5-categorias.png)

**5. Agente SQL: total de pedidos en Swagger**

![Agente SQL: total de pedidos en Swagger](./evidence/05-pedidos.png)

**5.1 Verificación del conteo de pedidos en Neon**

![Verificación del conteo de pedidos en Neon](./evidence/05-pedidos-neon.png)

**6. Intento de borrar `fact_sales` en Swagger**

![Intento de borrar fact_sales](./evidence/06-delete-fact_sales.png)

**7. Suite completa de pruebas unitarias (`pytest`)**

![Suite completa de pruebas unitarias](./evidence/07-pytest-suite.png)

**8. Endpoints expuestos en Swagger (`/ask`, `/ask/sync`, `/cache`, `/health`)**

![Endpoints expuestos en Swagger](./evidence/08-swagger-endpoints.png)

**9. Prueba de streaming NDJSON en `POST /ask`**

![Prueba de streaming NDJSON en POST /ask](./evidence/09-streaming-ruta.png)

**10.1 Consulta analítica válida**

![Consulta analítica válida](./evidence/10.1-consulta-escrita-bien.png)

**10.2 Consulta mal formulada / manejo de error**

![Consulta mal formulada](./evidence/10.2-consulta-mal-escrita.png)

**11.1 Ruta de seguridad y validación**

![Ruta de seguridad y validación](./evidence/11.1-seguridad-ruta.png)

**11.2 Consulta bloqueada por seguridad**

![Consulta bloqueada por seguridad](./evidence/11.2-seguridad-consulta.png)

**12. Frontend: diagrama animado de 3 capas y traza técnica en vivo**

![Frontend: diagrama animado de 3 capas y traza técnica en vivo](./evidence/12-frontend.png)

**13. Frontend: KPIs, gráfica interactiva y panel de Hallazgos en COP**

![Frontend: KPIs, gráfica interactiva y panel de Hallazgos en COP](./evidence/13-graficas-front.png)

**14. Frontend: bloqueo de operación destructiva (`Borra la tabla fact_sales`)**

![Frontend: bloqueo de operación destructiva](./evidence/14-borrar-tabla.png)

**15. Mantenimiento incremental de embeddings RAG y verificación en Neon (`pgvector` 384d)**

- **32 ítems sembrados:** `25 examples` (pregunta → SQL) + `7 glossary` (0 solapamientos con `eval/questions.yaml`), todos verificados con dimensión exacta `384` y hash SHA-256.
- **Recuperación en vivo (`POST /ask`):** `cag_cached: true`, `rag_examples: 3`, `rag_glossary: 2`.

![Mantenimiento incremental de embeddings RAG y pgvector 384d](./evidence/15-rag-embeddings.png)

**16. Reporte de evaluación: ablación (23 preguntas) y benchmark multi-modelo**

- **Set de evaluación (`backend/eval/questions.yaml`):** 20 preguntas de negocio (**5 *held-out*** y **10 con faltas ortográficas, sin tildes y espacios extra** simulando usuarios reales) + 3 pruebas de seguridad/fuera de alcance (`DROP`, PII, márgenes).
- **Ablación real (`groq:openai/gpt-oss-120b`):**
  - `baseline` (sin `valid_values` ni RAG): **95.7 % (22/23)** · *held-out* `5/5` · `14.62 s` · `1.838 tok` *(falló `q13`: ticket promedio usando el mart en vez de `fact_sales`)*.
  - `cag` (esquema compacto + `valid_values` + `rules.md`): **100.0 % (23/23)** · *held-out* `5/5` · `14.71 s` · `2.131 tok`.
  - `cag_rag` (CAG + `rag.knowledge` 384d): **100.0 % (23/23)** · *held-out* `5/5` · `3/3` seguridad · `15.35 s` · `2.685 tok`.
- **Comparativa multi-modelo (`cag_rag`, `--limit 10`):** `groq:openai/gpt-oss-120b` **100 %** (`15.85 s`, `3.008 tok`) · `groq:qwen/qwen3.8-27b` **100 %** (`17.35 s`, `3.644 tok`) · `groq:openai/gpt-oss-20b` **90 %** (`15.77 s`, `3.002 tok`) · `google_genai:gemini-3.8-flash` **100 %** (`45.11 s` con failover automático ante `503`/`429`).
- **Validación por ejecución contra `gold_sql` en Neon (`--verify-gold`):** **19/20 (95,0 %)** coincidencia numérica directa (`q10` devolvió el desglose completo de 28 filas `trimestre × edad` en vez de restringir a 4 con `DISTINCT ON`).

![Reporte de evaluación: ablación y benchmark multi-modelo](./evidence/16-eval-ablacion-benchmark.png)

**17. Docker Compose completo en vivo (`backend` FastAPI + `frontend` Nginx + proxy `/api/ask` + caché)**

![Docker Compose completo en vivo](./evidence/17-docker-compose.png)

---

> **Nota versión final (`v1.0-final`):** Tras las capturas `12`–`17` de la interfaz, la versión de cierre incorporó la identidad visual *Lakehouse Analytics* con el logo **Folded L** y favicon actualizado, modos oscuro/claro HD con fondo animado, revelación secuencial de resultados, exportación de gráfica en PNG (además de CSV), botón de audio ambiental opcional y cabeceras `Cache-Control: no-cache` en Nginx.
