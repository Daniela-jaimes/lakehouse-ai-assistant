import {
  Activity,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import type { FlowNodesState, NodeStage, QueryRun } from '../types/stream';
import { INITIAL_FLOW } from '../types/stream';
import { formatModelName } from '../utils/format';

interface ArchitectureFlowProps {
  run: QueryRun | null;
  collapsed: boolean;
  canInspectTrace?: boolean;
  onToggleCollapse: () => void;
}

function stageLabel(stage: NodeStage, fallback: string): string {
  switch (stage) {
    case 'active':
      return 'Procesando...';
    case 'done':
      return 'Completado';
    case 'error':
      return 'Bloqueado / Error';
    case 'skipped':
      return 'Omitido';
    default:
      return fallback;
  }
}

interface EdgeConfig {
  id: string;
  d: string;
  active: boolean;
  done: boolean;
  error?: boolean;
  label?: { x: number; y: number; text: string };
}

export function ArchitectureFlow({
  run,
  collapsed,
  canInspectTrace = false,
  onToggleCollapse,
}: ArchitectureFlowProps) {
  const [showTrace, setShowTrace] = useState(false);
  const flow: FlowNodesState = run?.flow ?? INITIAL_FLOW;
  const isStreaming = run?.status === 'streaming';
  const isIdle = !run;
  const lastValidation = run?.validations[run.validations.length - 1];

  const activeStepCount = [
    flow.frontend,
    flow.context,
    flow.sqlAgent,
    flow.neonGold,
    flow.charts,
    flow.analyst,
  ].filter((s) => s === 'done').length;

  // Planar, zero-crossing connector layout matching Image 3's exact node placement:
  // Backend: [3 · Gráficas (TL), 2 · Agente SQL (TR), 4 · Analista (BL), 1 · Contexto (BR)]
  // Neon:    [Modelo Gold (Top), pgvector (Bottom)]
  const edges: EdgeConfig[] = [
    {
      id: 'fe-ctx',
      d: 'M 168 128 L 204 128 L 204 203 L 572 203 L 572 190',
      active: flow.frontend === 'active' || flow.context === 'active' || isIdle,
      done: flow.context === 'done',
      label: { x: 204, y: 218, text: 'POST /ask' },
    },
    {
      id: 'ctx-pgv',
      d: 'M 660 161 L 746 161',
      active: flow.context === 'active',
      done: flow.pgvector === 'done',
      label: { x: 703, y: 152, text: 'top-k RAG' },
    },
    {
      id: 'ctx-sql',
      d: 'M 572 132 L 572 100',
      active: flow.context === 'done' && flow.sqlAgent === 'active',
      done: flow.sqlAgent === 'done',
    },
    {
      id: 'sql-gold',
      d: 'M 660 71 L 746 71',
      active: flow.neonGold === 'active',
      done: flow.neonGold === 'done',
      error: flow.neonGold === 'error',
      label: { x: 703, y: 62, text: 'SQL' },
    },
    {
      id: 'sql-chart',
      d: 'M 484 71 L 444 71',
      active: flow.charts === 'active',
      done: flow.charts === 'done',
    },
    {
      id: 'chart-analyst',
      d: 'M 356 100 L 356 132',
      active: flow.analyst === 'active',
      done: flow.analyst === 'done',
    },
    {
      id: 'analyst-fe',
      d: 'M 268 161 L 224 161 L 224 98 L 168 98',
      active: flow.analyst === 'active' && isStreaming,
      done: run?.status === 'done',
      label: { x: 204, y: 88, text: 'NDJSON' },
    },
  ];

  const contextSub = run?.context
    ? `${run.context.cag_cached ? 'CAG caché' : 'CAG nuevo'} · ${run.context.rag_examples} RAG`
    : stageLabel(flow.context, 'CAG esquema + RAG');

  const sqlSub = lastValidation
    ? lastValidation.status === 'ok'
      ? 'sqlglot OK · SELECT'
      : 'Rechazada por sqlglot'
    : stageLabel(flow.sqlAgent, 'Genera y valida SQL');

  const goldSub = run?.table
    ? `${run.table.total_rows.toLocaleString('es-CO')} filas · agent_ro`
    : stageLabel(flow.neonGold, '7 tablas · agent_ro');

  const pgvSub = run?.context
    ? run.context.rag_examples > 0 || run.context.rag_glossary > 0
      ? `${run.context.rag_examples} ej. · ${run.context.rag_glossary} glosario`
      : 'Sin coincidencias'
    : stageLabel(flow.pgvector, 'Embeddings 384d');

  const chartSub = run?.chart
    ? `Tipo: ${run.chart.spec.chart_type}`
    : stageLabel(flow.charts, 'Plotly básico');

  const analystSub = run?.analysisText
    ? run.status === 'streaming'
      ? 'Transmitiendo...'
      : 'Síntesis en COP'
    : run?.directAnswer
      ? 'Respuesta directa'
      : stageLabel(flow.analyst, 'Interpretación COP');

  const activeModel = run?.metrics?.model
    ? formatModelName(run.metrics.model)
    : 'Groq · Gemini · Ollama';

  const mobileSteps: { title: string; sub: string; stage: NodeStage }[] = [
    {
      title: 'Frontend · Pregunta',
      sub: run?.status === 'streaming' ? 'Stream NDJSON activo' : run ? 'Consulta enviada' : 'React · POST /ask',
      stage: flow.frontend,
    },
    { title: '1 · Contexto (CAG + pgvector)', sub: contextSub, stage: flow.context },
    { title: '2 · Agente SQL (sqlglot)', sub: sqlSub, stage: flow.sqlAgent },
    { title: 'Neon · Modelo Gold', sub: goldSub, stage: flow.neonGold },
    { title: '3 · Gráficas (Plotly)', sub: chartSub, stage: flow.charts },
    { title: '4 · Analista IA', sub: analystSub, stage: flow.analyst },
  ];

  const renderNode = (
    x: number,
    y: number,
    w: number,
    h: number,
    title: string,
    subtitle: string,
    stage: NodeStage,
  ) => {
    const isActive = stage === 'active';
    const isDone = stage === 'done';
    const isError = stage === 'error';
    const isSkipped = stage === 'skipped';

    return (
      <g
        className={`flow-node flow-node--${stage}`}
        transform={`translate(${x}, ${y})`}
      >
        <rect width={w} height={h} rx={12} className="flow-node-rect" />
        <circle
          cx={16}
          cy={20}
          r={4.2}
          className={`flow-status-dot flow-status-dot--${stage}`}
        />
        {isActive && <circle cx={16} cy={20} r={8} className="flow-status-ring" />}
        <text x={28} y={24} className="flow-node-title">
          {title}
        </text>
        <text
          x={14}
          y={45}
          className={`flow-node-sub ${isError ? 'is-error' : ''} ${isSkipped ? 'is-skipped' : ''} ${isDone ? 'is-done' : ''}`}
        >
          {subtitle.length > 24 ? `${subtitle.slice(0, 23)}…` : subtitle}
        </text>
      </g>
    );
  };

  return (
    <section className="surface-card flow-card" aria-label="Flujo de arquitectura en vivo">
      <div className="flow-header">
        <div className="flow-header-left">
          <span className={`flow-live-pill ${isStreaming ? 'is-streaming' : run?.status === 'done' ? 'is-done' : ''}`}>
            <Activity size={13} strokeWidth={2} />
            {isStreaming
              ? 'Flujo en vivo'
              : run?.cached
                ? 'Reproducido desde caché LRU'
                : run?.status === 'done'
                  ? `Flujo completado (${activeStepCount}/6 etapas)`
                  : 'Arquitectura del pipeline'}
          </span>
          <span className="flow-header-caption">
            Tres capas: interfaz, backend con IA y datos en Neon
          </span>
        </div>

        <div className="flow-header-actions">
          {run && canInspectTrace && (
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => setShowTrace((prev) => !prev)}
            >
              <Layers size={14} strokeWidth={1.75} />
              <span>{showTrace ? 'Ocultar traza' : 'Ver traza'}</span>
            </button>
          )}
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
          >
            <span>{collapsed ? 'Mostrar diagrama' : 'Contraer'}</span>
            {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="flow-canvas-wrap flow-desktop-diagram">
            <svg
              viewBox="0 0 920 264"
              className="flow-svg"
              role="img"
              aria-label="Diagrama animado de tres capas: Frontend, Backend FastAPI y LangChain, Neon PostgreSQL"
            >
              <defs>
                <marker
                  id="arrow-idle"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#b7b9b1" />
                </marker>
                <marker
                  id="arrow-active"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#111210" />
                </marker>
                <marker
                  id="arrow-done"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#15803d" />
                </marker>
                <marker
                  id="arrow-error"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#b91c1c" />
                </marker>
              </defs>

              {/* Layer group containers */}
              <rect x="252" y="10" width="424" height="244" rx="16" className="flow-group-box" />
              <text x="268" y="28" className="flow-group-label">
                Backend · FastAPI + LangChain
              </text>

              <rect x="734" y="10" width="174" height="244" rx="16" className="flow-group-box flow-group-box--db" />
              <text x="748" y="28" className="flow-group-label">
                Neon · PostgreSQL
              </text>

              {/* Animated Connector Paths */}
              {edges.map((edge) => {
                const marker = edge.error
                  ? 'url(#arrow-error)'
                  : edge.active
                    ? 'url(#arrow-active)'
                    : edge.done
                      ? 'url(#arrow-done)'
                      : 'url(#arrow-idle)';
                return (
                  <g key={edge.id}>
                    <path
                      d={edge.d}
                      className={`flow-edge ${edge.active ? 'is-active' : ''} ${edge.done ? 'is-done' : ''} ${edge.error ? 'is-error' : ''}`}
                      markerEnd={marker}
                    />
                    {edge.active && (
                      <circle r="3.5" className="flow-packet">
                        <animateMotion
                          dur={isIdle ? '3.4s' : '1.4s'}
                          repeatCount="indefinite"
                          path={edge.d}
                        />
                      </circle>
                    )}
                    {edge.label && (
                      <text
                        x={edge.label.x}
                        y={edge.label.y}
                        textAnchor="middle"
                        className="flow-edge-label"
                      >
                        {edge.label.text}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Layer 1: Frontend */}
              {renderNode(
                12,
                82,
                156,
                64,
                'Frontend',
                run?.status === 'streaming'
                  ? 'Recibiendo stream...'
                  : run
                    ? 'Consulta enviada'
                    : 'React · Chat + Plotly',
                flow.frontend,
              )}

              {/* Layer 2: Backend (exact Image 3 grid) */}
              {renderNode(268, 42, 176, 58, '3 · Gráficas', chartSub, flow.charts)}
              {renderNode(484, 42, 176, 58, '2 · Agente SQL', sqlSub, flow.sqlAgent)}
              {renderNode(268, 132, 176, 58, '4 · Analista', analystSub, flow.analyst)}
              {renderNode(484, 132, 176, 58, '1 · Contexto', contextSub, flow.context)}

              {/* LLM runtime bar inside Backend */}
              <g transform="translate(268, 214)">
                <rect width="392" height="28" rx="9" className="flow-llm-bar" />
                <text x="12" y="18" className="flow-llm-text">
                  Modelo LLM: {activeModel}
                </text>
                <text x="380" y="18" textAnchor="end" className="flow-llm-tag">
                  {run?.metrics?.cached ? 'CACHE' : 'FALLBACKS'}
                </text>
              </g>

              {/* Layer 3: Neon PostgreSQL */}
              {renderNode(746, 42, 150, 58, 'Modelo Gold', goldSub, flow.neonGold)}
              {renderNode(746, 132, 150, 58, 'pgvector', pgvSub, flow.pgvector)}

              <g transform="translate(746, 214)">
                <rect width="150" height="28" rx="9" className="flow-note-bar" />
                <text x="75" y="18" textAnchor="middle" className="flow-note-text">
                  Lakehouse AWS · 20 %
                </text>
              </g>
            </svg>
          </div>

          <ol className="flow-mobile-list" aria-label="Etapas del pipeline">
            {mobileSteps.map((step, index) => (
              <li key={step.title} className={`flow-mobile-step is-${step.stage}`}>
                <div className="flow-mobile-rail" aria-hidden="true">
                  <span className={`flow-mobile-dot is-${step.stage}`} />
                  {index < mobileSteps.length - 1 && (
                    <span className={`flow-mobile-line is-${step.stage}`} />
                  )}
                </div>
                <div className="flow-mobile-content">
                  <span className="flow-mobile-title">{step.title}</span>
                  <span className="flow-mobile-sub">{step.sub}</span>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}

      {showTrace && run && (
        <div className="trace-drawer">
          <div className="trace-item">
            <span className="trace-icon">
              <Sparkles size={14} strokeWidth={1.75} />
            </span>
            <div>
              <strong>Contexto CAG + RAG:</strong>{' '}
              {run.context ? (
                <span>
                  CAG {run.context.cag_cached ? 'en caché' : 'precargado'} ·{' '}
                  {run.context.rag_examples} ejemplos SQL · {run.context.rag_glossary} términos de glosario
                </span>
              ) : (
                <span>Pendiente</span>
              )}
            </div>
          </div>

          {run.validations.map((v, idx) => (
            <div className="trace-item" key={`val-${idx}`}>
              <span className={`trace-icon ${v.status === 'ok' ? 'is-ok' : 'is-err'}`}>
                {v.status === 'ok' ? (
                  <ShieldCheck size={14} strokeWidth={1.75} />
                ) : (
                  <ShieldAlert size={14} strokeWidth={1.75} />
                )}
              </span>
              <div>
                <strong>Validación sqlglot #{idx + 1}:</strong>{' '}
                {v.status === 'ok' ? (
                  <span>Consulta SELECT sobre esquema Gold aprobada con LIMIT seguro.</span>
                ) : (
                  <span className="text-danger">{v.error || 'Sentencia bloqueada.'}</span>
                )}
              </div>
            </div>
          ))}

          {run.steps.map((step, idx) => (
            <div className="trace-item" key={`step-${idx}`}>
              <span className="trace-icon">
                <Database size={14} strokeWidth={1.75} />
              </span>
              <div>
                <strong>Herramienta `{step.name}`:</strong>{' '}
                {step.rows !== undefined
                  ? `${step.rows.toLocaleString('es-CO')} filas devueltas desde Neon.`
                  : 'Ejecutando sobre Neon...'}
              </div>
            </div>
          ))}

          {run.metrics && (
            <div className="trace-item">
              <span className="trace-icon">
                <Cpu size={14} strokeWidth={1.75} />
              </span>
              <div className="tabular-nums">
                <strong>Métricas:</strong> {run.metrics.tokens_input.toLocaleString('es-CO')} in /{' '}
                {run.metrics.tokens_output.toLocaleString('es-CO')} out ({run.metrics.tokens_total.toLocaleString('es-CO')} total) ·{' '}
                {run.metrics.elapsed_ms} ms · modelo {run.metrics.model}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
