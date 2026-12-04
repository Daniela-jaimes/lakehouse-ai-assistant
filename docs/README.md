# Evidencias

Evidencias de cada fase del proyecto **Asistente de analítica con IA sobre el Lakehouse**: datos en Neon, seguridad, API FastAPI, streaming NDJSON y frontend React.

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

**13. Frontend Mockup: KPIs, gráfica interactiva y panel de Hallazgos en COP**

![Frontend: KPIs, gráfica interactiva y panel de Hallazgos en COP](./evidence/13-graficas-front.png)

**14. Frontend Mockup: bloqueo de operación destructiva (`Borra la tabla fact_sales`)**

![Frontend: bloqueo de operación destructiva](./evidence/14-borrar-tabla.png)

**15. Mantenimiento incremental de embeddings RAG y verificación en Neon (`pgvector` 384d)**

![Mantenimiento incremental de embeddings RAG y pgvector 384d](./evidence/15-rag-embeddings.png)

**16. Reporte de evaluación: ablación (23 preguntas) y benchmark multi-modelo**

![Reporte de evaluación: ablación y benchmark multi-modelo](./evidence/16-eval-ablacion-benchmark.png)

**17. Docker Compose completo en vivo (`backend` FastAPI + `frontend` Nginx + proxy `/api/ask` + caché)**

![Docker Compose completo en vivo](./evidence/17-docker-compose.png)
