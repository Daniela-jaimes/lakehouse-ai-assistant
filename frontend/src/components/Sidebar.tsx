import {
  Database,
  History,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { HealthResult } from '../api/client';
import type { QueryRun } from '../types/stream';

interface SidebarProps {
  history: QueryRun[];
  activeId: string | null;
  health: HealthResult;
  checkingHealth: boolean;
  cacheMessage: string | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onNewQuestion: () => void;
  onSelectRun: (id: string) => void;
  onDeleteRun: (id: string) => void;
  onRefreshHealth: () => void;
  onClearCache: () => void;
}

export function Sidebar({
  history,
  activeId,
  health,
  checkingHealth,
  cacheMessage,
  mobileOpen,
  onCloseMobile,
  onNewQuestion,
  onSelectRun,
  onDeleteRun,
  onRefreshHealth,
  onClearCache,
}: SidebarProps) {
  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside className={`sidebar ${mobileOpen ? 'is-open' : ''}`} aria-label="Navegación e historial">
        <div className="sidebar-top">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path
                  d="M4 16.5L12 20.5L20 16.5M4 12L12 16L20 12M12 3.5L4 7.5L12 11.5L20 7.5L12 3.5Z"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className="brand-copy">
              <span className="brand-name">Lakehouse AI</span>
              <span className="brand-meta">Modelo Gold · Neon</span>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onCloseMobile}
            aria-label="Cerrar menú lateral"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <button
          type="button"
          className="new-query-btn"
          onClick={() => {
            onNewQuestion();
            onCloseMobile();
          }}
        >
          <Plus size={16} strokeWidth={2} />
          <span>Nueva pregunta</span>
        </button>

        <div className="sidebar-section-head">
          <History size={13} strokeWidth={1.75} />
          <span>Historial</span>
          {history.length > 0 && (
            <span className="sidebar-count tabular-nums">{history.length}</span>
          )}
        </div>

        <nav className="history-list" aria-label="Consultas recientes">
          {history.length === 0 ? (
            <p className="history-empty">
              Tus consultas de esta sesión aparecerán aquí para volver a revisarlas al instante.
            </p>
          ) : (
            history.map((item) => {
              const selected = item.id === activeId;
              const statusClass =
                item.status === 'streaming'
                  ? 'is-streaming'
                  : item.status === 'error'
                    ? 'is-error'
                    : 'is-done';

              return (
                <div
                  key={item.id}
                  className={`history-row ${selected ? 'is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="history-btn"
                    onClick={() => {
                      onSelectRun(item.id);
                      onCloseMobile();
                    }}
                    title={item.question}
                  >
                    <span className={`history-dot ${statusClass}`} aria-hidden="true" />
                    <span className="history-text">{item.question}</span>
                  </button>
                  <button
                    type="button"
                    className="history-del-btn"
                    onClick={() => onDeleteRun(item.id)}
                    aria-label={`Eliminar "${item.question}" del historial`}
                    title="Eliminar del historial"
                  >
                    <Trash2 size={13} strokeWidth={1.75} />
                  </button>
                </div>
              );
            })
          )}
        </nav>

        <div className="sidebar-footer">
          <div className="connection-box">
            <div className="connection-row">
              <span className={`health-dot ${health.ok ? 'is-online' : 'is-offline'}`} />
              <div className="connection-text">
                <span className="connection-title">
                  {health.ok ? 'Datos conectados' : 'API sin conexión'}
                </span>
                <span className="connection-sub">
                  {health.ok ? 'Neon · rol agent_ro' : 'Inicia FastAPI en :8000'}
                </span>
              </div>
              <button
                type="button"
                className="icon-btn-dark"
                onClick={onRefreshHealth}
                disabled={checkingHealth}
                aria-label="Verificar conexión con Neon"
                title="Verificar conexión"
              >
                <RefreshCw size={14} className={checkingHealth ? 'spin' : ''} />
              </button>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-action-btn"
            onClick={onClearCache}
          >
            <Database size={14} strokeWidth={1.75} />
            <span>{cacheMessage || 'Limpiar caché LRU'}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
