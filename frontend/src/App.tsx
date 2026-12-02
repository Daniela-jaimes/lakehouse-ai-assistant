import {
  Calendar,
  Menu,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkHealth,
  clearBackendCache,
  streamAsk,
  type HealthResult,
} from './api/client';
import { ArchitectureFlow } from './components/ArchitectureFlow';
import { InsightsPanel } from './components/InsightsPanel';
import { KpiStrip } from './components/KpiStrip';
import { PromptBar } from './components/PromptBar';
import { ResultsPanel } from './components/ResultsPanel';
import { Sidebar } from './components/Sidebar';
import {
  createEmptyRun,
  reduceRunEvent,
  type QueryRun,
} from './types/stream';

const STORAGE_KEY = 'lakehouse_ai_history_v1';
const MAX_HISTORY = 24;

function loadStoredHistory(): QueryRun[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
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
  const [history, setHistory] = useState<QueryRun[]>(() => loadStoredHistory());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [promptValue, setPromptValue] = useState('');
  const [bypassCache, setBypassCache] = useState(false);
  const [flowCollapsed, setFlowCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [health, setHealth] = useState<HealthResult>({ ok: false, status: 'checking' });
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeRun = history.find((item) => item.id === activeId) ?? null;
  const isStreaming = activeRun?.status === 'streaming';

  useEffect(() => {
    try {
      const serializable = history
        .filter((item) => item.status !== 'streaming')
        .slice(0, MAX_HISTORY);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch {
      // Ignore storage quota issues
    }
  }, [history]);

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
      const shouldBypass = overrideBypassCache ?? bypassCache;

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
    [bypassCache],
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

  const showTwoColumnResults =
    activeRun !== null &&
    (Boolean(activeRun.table) ||
      Boolean(activeRun.chart) ||
      Boolean(activeRun.sql?.raw) ||
      activeRun.validations.length > 0 ||
      activeRun.status === 'streaming');

  return (
    <div className="app-shell">
      <Sidebar
        history={history}
        activeId={activeId}
        health={health}
        checkingHealth={checkingHealth}
        cacheMessage={cacheMessage}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onNewQuestion={handleNewQuestion}
        onSelectRun={handleSelectRun}
        onDeleteRun={handleDeleteRun}
        onRefreshHealth={() => void refreshHealth()}
        onClearCache={() => void handleClearCache()}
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
            <div>
              <h1 className="topbar-title">Asistente de analítica</h1>
            </div>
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

        <div className="workspace-scroll">
          <div className="workspace-inner">
            <PromptBar
              value={promptValue}
              bypassCache={bypassCache}
              isStreaming={Boolean(isStreaming)}
              showSuggestions={!activeRun}
              onChange={setPromptValue}
              onToggleBypassCache={() => setBypassCache((prev) => !prev)}
              onSubmit={(q) => void executeQuestion(q)}
              onCancel={cancelActiveStream}
            />

            {activeRun && (
              <div className="query-status-strip">
                <span className={`query-status-icon ${isStreaming ? 'is-pulse' : ''}`}>
                  <Sparkles size={14} strokeWidth={2} />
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
            )}

            <ArchitectureFlow
              run={activeRun}
              collapsed={flowCollapsed}
              onToggleCollapse={() => setFlowCollapsed((prev) => !prev)}
            />

            {activeRun && (
              <>
                <KpiStrip run={activeRun} />

                {showTwoColumnResults ? (
                  <div className="results-grid">
                    <ResultsPanel run={activeRun} />
                    <InsightsPanel
                      run={activeRun}
                      onRetry={(noCache) =>
                        void executeQuestion(activeRun.question, noCache)
                      }
                    />
                  </div>
                ) : (
                  <InsightsPanel
                    run={activeRun}
                    onRetry={(noCache) =>
                      void executeQuestion(activeRun.question, noCache)
                    }
                  />
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
