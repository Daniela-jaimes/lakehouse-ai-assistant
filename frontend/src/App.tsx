import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Menu,
  PanelLeftOpen,
  RefreshCw,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkHealth,
  clearBackendCache,
  fetchBackendErrors,
  streamAsk,
  type BackendErrorEntry,
  type HealthResult,
} from './api/client';
import {
  loadSession,
  saveSession,
  type AuthSession,
} from './auth/session';
import { ArchitectureFlow } from './components/ArchitectureFlow';
import { BrandLogo } from './components/BrandLogo';
import { InsightsPanel } from './components/InsightsPanel';
import { KpiStrip } from './components/KpiStrip';
import { LoginScreen } from './components/LoginScreen';
import { PromptBar } from './components/PromptBar';
import { ResultsPanel } from './components/ResultsPanel';
import { Sidebar } from './components/Sidebar';
import {
  createEmptyRun,
  reduceRunEvent,
  type QueryRun,
} from './types/stream';

const STORAGE_PREFIX = 'lakehouse_ai_history_v1';
const MAX_HISTORY = 24;

function historyStorageKey(username: string): string {
  return `${STORAGE_PREFIX}_${username}`;
}

function loadStoredHistory(username: string | null): QueryRun[] {
  if (!username) return [];
  try {
    const raw = window.localStorage.getItem(historyStorageKey(username));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueryRun[];
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_HISTORY).map((item) => ({
      ...item,
      status: item.status === 'streaming' ? 'done' : item.status,
    }));
  } catch {
    return [];
  }
}

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());
  const [history, setHistory] = useState<QueryRun[]>(() =>
    loadStoredHistory(loadSession()?.username ?? null),
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [promptValue, setPromptValue] = useState('');
  const [bypassCache, setBypassCache] = useState(false);
  const [flowCollapsed, setFlowCollapsed] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [health, setHealth] = useState<HealthResult>({ ok: false, status: 'checking' });
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [errorsOpen, setErrorsOpen] = useState(false);
  const [errorsLoading, setErrorsLoading] = useState(false);
  const [errorsList, setErrorsList] = useState<BackendErrorEntry[]>([]);
  const [errorsCount, setErrorsCount] = useState<number | null>(null);
  const [errorsFetchError, setErrorsFetchError] = useState<string | null>(null);

  const isAdmin = session?.role === 'admin';
  const abortRef = useRef<AbortController | null>(null);
  const activeRun = history.find((item) => item.id === activeId) ?? null;
  const isStreaming = activeRun?.status === 'streaming';

  const loadErrors = useCallback(async () => {
    setErrorsLoading(true);
    setErrorsFetchError(null);
    try {
      const res = await fetchBackendErrors();
      setErrorsList(res.errors);
      setErrorsCount(res.count);
    } catch (err) {
      setErrorsFetchError(err instanceof Error ? err.message : 'Sin conexión a API');
    } finally {
      setErrorsLoading(false);
    }
  }, []);

  const handleToggleErrors = useCallback(() => {
    setErrorsOpen((prev) => {
      const next = !prev;
      if (next) void loadErrors();
      return next;
    });
  }, [loadErrors]);

  const handleLogin = useCallback((nextSession: AuthSession) => {
    saveSession(nextSession);
    setSession(nextSession);
    setHistory(loadStoredHistory(nextSession.username));
    setActiveId(null);
    setPromptValue('');
    setErrorsOpen(false);
    if (nextSession.role !== 'admin') {
      setBypassCache(false);
    }
  }, []);

  const handleLogout = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    saveSession(null);
    setSession(null);
    setHistory([]);
    setActiveId(null);
    setPromptValue('');
    setBypassCache(false);
    setErrorsOpen(false);
  }, []);

  useEffect(() => {
    if (!session) return;
    try {
      const serializable = history
        .filter((item) => item.status !== 'streaming')
        .slice(0, MAX_HISTORY);
      window.localStorage.setItem(
        historyStorageKey(session.username),
        JSON.stringify(serializable),
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [history, session]);

  const refreshHealth = useCallback(async () => {
    setCheckingHealth(true);
    const res = await checkHealth();
    setHealth(res);
    setCheckingHealth(false);
  }, []);

  useEffect(() => {
    void refreshHealth();
    const timer = window.setInterval(() => {
      void refreshHealth();
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [refreshHealth]);

  const cancelActiveStream = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setHistory((prev) =>
      prev.map((item) =>
        item.status === 'streaming'
          ? {
              ...item,
              status: 'done',
              directAnswer:
                item.analysisText || item.directAnswer || 'Consulta detenida por el usuario.',
            }
          : item,
      ),
    );
  }, []);

  const executeQuestion = useCallback(
    async (rawQuestion: string, overrideBypassCache?: boolean) => {
      const question = rawQuestion.trim();
      if (question.length < 3) return;

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const initial = createEmptyRun(runId, question);
      const shouldBypass = isAdmin ? (overrideBypassCache ?? bypassCache) : false;

      setPromptValue(question);
      setActiveId(runId);
      setFlowCollapsed(false);
      setHistory((prev) => [initial, ...prev].slice(0, MAX_HISTORY));

      try {
        await streamAsk(
          question,
          { bypassCache: shouldBypass, signal: controller.signal },
          (event) => {
            setHistory((prev) =>
              prev.map((item) =>
                item.id === runId ? reduceRunEvent(item, event) : item,
              ),
            );
          },
        );
        setHistory((prev) =>
          prev.map((item) =>
            item.id === runId && item.status === 'streaming'
              ? { ...item, status: 'done' }
              : item,
          ),
        );
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        const message =
          err instanceof Error
            ? err.message
            : 'Error inesperado al comunicarse con el backend.';
        setHistory((prev) =>
          prev.map((item) =>
            item.id === runId
              ? reduceRunEvent(item, {
                  type: 'error',
                  data: { code: 'NetworkError', message },
                })
              : item,
          ),
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [bypassCache, isAdmin],
  );

  const handleNewQuestion = useCallback(() => {
    if (isStreaming) {
      cancelActiveStream();
    }
    setActiveId(null);
    setPromptValue('');
    setFlowCollapsed(false);
  }, [cancelActiveStream, isStreaming]);

  const handleSelectRun = useCallback(
    (id: string) => {
      if (isStreaming && id !== activeId) {
        cancelActiveStream();
      }
      const found = history.find((item) => item.id === id);
      if (found) {
        setActiveId(id);
        setPromptValue(found.question);
      }
    },
    [activeId, cancelActiveStream, history, isStreaming],
  );

  const handleDeleteRun = useCallback(
    (id: string) => {
      if (id === activeId) {
        if (isStreaming) cancelActiveStream();
        setActiveId(null);
        setPromptValue('');
      }
      setHistory((prev) => prev.filter((item) => item.id !== id));
    },
    [activeId, cancelActiveStream, isStreaming],
  );

  const handleClearCache = useCallback(async () => {
    try {
      const res = await clearBackendCache();
      setCacheMessage(`Caché limpia (${res.cleared})`);
      window.setTimeout(() => setCacheMessage(null), 2600);
    } catch {
      setCacheMessage('Sin conexión a API');
      window.setTimeout(() => setCacheMessage(null), 2600);
    }
  }, []);

  // Sequential progressive reveal: 1. Pipeline -> 2. KPIs -> 3. Gráfica/Tabla/SQL -> 4. Hallazgos
  const showKpis =
    activeRun !== null &&
    (Boolean(activeRun.table) ||
      activeRun.validations.length > 0 ||
      Boolean(activeRun.directAnswer) ||
      Boolean(activeRun.metrics) ||
      Boolean(activeRun.error) ||
      activeRun.status !== 'streaming');

  const showResults =
    activeRun !== null &&
    (Boolean(activeRun.table) ||
      Boolean(activeRun.chart) ||
      (isAdmin && (Boolean(activeRun.sql?.raw) || activeRun.validations.length > 0)));

  const showInsights =
    activeRun !== null &&
    (Boolean(activeRun.analysisText) ||
      Boolean(activeRun.directAnswer) ||
      Boolean(activeRun.error) ||
      activeRun.flow.analyst === 'active' ||
      activeRun.flow.analyst === 'done' ||
      activeRun.status !== 'streaming');

  if (!session) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'is-sidebar-hidden' : ''}`}>
      <Sidebar
        session={session}
        history={history}
        activeId={activeId}
        health={health}
        checkingHealth={checkingHealth}
        cacheMessage={cacheMessage}
        errorsOpen={errorsOpen}
        errorsCount={errorsCount}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        onToggleCollapse={() => setSidebarCollapsed(true)}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onNewQuestion={handleNewQuestion}
        onSelectRun={handleSelectRun}
        onDeleteRun={handleDeleteRun}
        onRefreshHealth={() => void refreshHealth()}
        onClearCache={() => void handleClearCache()}
        onToggleErrors={handleToggleErrors}
        onLogout={handleLogout}
      />

      <main className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir historial y estado de conexión"
            >
              <Menu size={18} strokeWidth={1.85} />
            </button>
            {sidebarCollapsed && (
              <button
                type="button"
                className="desktop-menu-btn"
                onClick={() => setSidebarCollapsed(false)}
                aria-label="Mostrar menú lateral"
                title="Mostrar historial y menú"
              >
                <PanelLeftOpen size={17} strokeWidth={1.85} />
              </button>
            )}
            {sidebarCollapsed && <BrandLogo size={28} variant="on-dark" />}
            <h1 className="topbar-title">Asistente de analítica</h1>
          </div>

          <div className="topbar-meta">
            <span className="meta-pill">
              <Calendar size={13} strokeWidth={1.85} />
              <span>Corte 2026-11-11 · Muestra 20 %</span>
            </span>
            {activeRun?.cached && (
              <span className="meta-pill meta-pill--positive">
                <Zap size={13} strokeWidth={2} />
                <span>Caché LRU</span>
              </span>
            )}
          </div>
        </header>

        <div className={`workspace-scroll ${!activeRun && !errorsOpen ? 'is-empty' : ''}`}>
          <div className={`workspace-inner ${!activeRun && !errorsOpen ? 'is-empty' : ''}`}>
            {isAdmin && errorsOpen && (
              <section className="surface-card errors-panel reveal-step" aria-label="Errores recientes del sistema">
                <div className="errors-panel-head">
                  <div className="errors-panel-title">
                    <AlertTriangle size={16} strokeWidth={2} />
                    <h2 className="panel-heading">Errores recientes del backend</h2>
                    {errorsCount !== null && (
                      <span className="kpi-badge kpi-badge--neutral tabular-nums">
                        {errorsCount}
                      </span>
                    )}
                  </div>
                  <div className="flow-header-actions">
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() => void loadErrors()}
                      disabled={errorsLoading}
                    >
                      <RefreshCw size={13} className={errorsLoading ? 'spin' : ''} />
                      <span>Actualizar</span>
                    </button>
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() => setErrorsOpen(false)}
                      aria-label="Cerrar panel de errores"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                {errorsFetchError ? (
                  <p className="errors-empty text-danger">{errorsFetchError}</p>
                ) : errorsList.length === 0 ? (
                  <p className="errors-empty">Sin errores registrados en la sesión actual del backend.</p>
                ) : (
                  <ul className="errors-list">
                    {[...errorsList].reverse().slice(0, 12).map((entry, idx) => (
                      <li key={`${entry.timestamp}-${idx}`} className="errors-item">
                        <div className="errors-item-meta tabular-nums">
                          <span className="errors-source">{entry.source}</span>
                          <span>{entry.timestamp}</span>
                        </div>
                        {entry.context && <div className="errors-context">{entry.context}</div>}
                        <div className="errors-msg">{entry.error}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <PromptBar
              value={promptValue}
              bypassCache={bypassCache}
              canBypassCache={isAdmin}
              isStreaming={Boolean(isStreaming)}
              showSuggestions={!activeRun && !errorsOpen}
              onChange={setPromptValue}
              onToggleBypassCache={() => setBypassCache((prev) => !prev)}
              onSubmit={(q) => void executeQuestion(q)}
              onCancel={cancelActiveStream}
            />

            {activeRun && (
              <>
                <div className="query-status-strip reveal-step">
                  <span className={`query-status-icon ${isStreaming ? 'is-pulse' : ''}`}>
                    {isStreaming ? (
                      <Activity size={14} strokeWidth={2} />
                    ) : (
                      <CheckCircle2 size={14} strokeWidth={2} />
                    )}
                  </span>
                  <span className="query-status-text">
                    {isStreaming
                      ? 'Analizando sobre el modelo Gold en Neon...'
                      : activeRun.error
                        ? 'La consulta encontró un error durante la ejecución.'
                        : activeRun.directAnswer?.trim().toUpperCase().startsWith('SIN_DATOS')
                          ? 'Consulta evaluada fuera de la cobertura de la capa Gold.'
                          : 'Resultados verificados sobre la capa Gold (solo lectura).'}
                  </span>
                </div>

                {/* 1. Arquitectura del pipeline en vivo (solo Admin) */}
                {isAdmin && (
                  <div className="reveal-step">
                    <ArchitectureFlow
                      run={activeRun}
                      collapsed={flowCollapsed}
                      canInspectTrace={isAdmin}
                      onToggleCollapse={() => setFlowCollapsed((prev) => !prev)}
                    />
                  </div>
                )}

                {/* 2. KPIs (Admin: 4 tarjetas + popover técnico | Usuario: 3 tarjetas + lenguaje natural) */}
                {showKpis && <KpiStrip run={activeRun} isAdmin={isAdmin} />}

                {/* 3. Gráfica / Tabla (+ SQL solo para Admin) */}
                {showResults && (
                  <div className="reveal-step">
                    <ResultsPanel run={activeRun} canViewSql={isAdmin} />
                  </div>
                )}

                {/* 4. Hallazgos del analista */}
                {showInsights && (
                  <div className="reveal-step">
                    <InsightsPanel
                      run={activeRun}
                      canRecalculate={isAdmin}
                      showMetrics={isAdmin}
                      onRetry={(noCache) =>
                        void executeQuestion(activeRun.question, noCache)
                      }
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
