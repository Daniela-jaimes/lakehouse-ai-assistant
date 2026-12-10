import {
  AlertTriangle,
  Database,
  History,
  LogOut,
  PanelLeftClose,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { HealthResult } from '../api/client';
import type { AuthSession } from '../auth/session';
import type { QueryRun } from '../types/stream';
import { BrandLogo } from './BrandLogo';

interface SidebarProps {
  session: AuthSession;
  history: QueryRun[];
  activeId: string | null;
  health: HealthResult;
  checkingHealth: boolean;
  cacheMessage: string | null;
  errorsOpen: boolean;
  errorsCount: number | null;
  theme?: 'dark' | 'light';
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onNewQuestion: () => void;
  onSelectRun: (id: string) => void;
  onDeleteRun: (id: string) => void;
  onRefreshHealth: () => void;
  onClearCache: () => void;
  onToggleErrors: () => void;
  onLogout: () => void;
}

export function Sidebar({
  session,
  history,
  activeId,
  health,
  checkingHealth,
  cacheMessage,
  errorsOpen,
  errorsCount,
  theme = 'dark',
  collapsed,
  mobileOpen,
  onToggleCollapse,
  onCloseMobile,
  onNewQuestion,
  onSelectRun,
  onDeleteRun,
  onRefreshHealth,
  onClearCache,
  onToggleErrors,
  onLogout,
}: SidebarProps) {
  const isAdmin = session.role === 'admin';
  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        className={`sidebar ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-open' : ''}`}
        aria-label="Navegación e historial"
      >
        <div className="sidebar-top">
          <div className="brand">
            <BrandLogo size={34} variant={theme === 'dark' ? 'on-dark' : 'on-light'} />
            <div className="brand-copy">
              <span className="brand-name">Lakehouse Analytics</span>
              <span className="brand-meta">Analítica · Neon</span>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-toggle-btn"
            onClick={onToggleCollapse}
            aria-label="Ocultar menú lateral"
            title="Ocultar menú"
          >
            <PanelLeftClose size={17} strokeWidth={1.75} />
          </button>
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
                  {isAdmin
                    ? health.ok
                      ? 'Datos conectados'
                      : 'API sin conexión'
                    : health.ok
                      ? 'Asistente en línea'
                      : 'Asistente sin conexión'}
                </span>
                {isAdmin && (
                  <span className="connection-sub">
                    {health.ok ? 'Neon · rol agent_ro' : 'Inicia FastAPI en :8000'}
                  </span>
                )}
              </div>
              {isAdmin && (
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
              )}
            </div>
          </div>

          {isAdmin && (
            <>
              <button
                type="button"
                className="sidebar-action-btn"
                onClick={onClearCache}
              >
                <Database size={14} strokeWidth={1.75} />
                <span>{cacheMessage || 'Limpiar caché LRU'}</span>
              </button>

              <button
                type="button"
                className={`sidebar-action-btn ${errorsOpen ? 'is-active' : ''}`}
                onClick={() => {
                  onToggleErrors();
                  onCloseMobile();
                }}
              >
                <AlertTriangle size={14} strokeWidth={1.75} />
                <span>Errores del sistema</span>
                {errorsCount !== null && (
                  <span className="sidebar-count tabular-nums">{errorsCount}</span>
                )}
              </button>
            </>
          )}

          <div className="sidebar-user-bar">
            <span className={`role-avatar ${isAdmin ? 'is-admin' : ''}`} aria-hidden="true">
              {isAdmin ? <Shield size={13} strokeWidth={2} /> : <User size={13} strokeWidth={2} />}
            </span>
            <div className="connection-text">
              <span className="connection-title">{session.displayName}</span>
              <span className="connection-sub">
                {isAdmin ? 'Rol Admin' : 'Rol Usuario'}
              </span>
            </div>
            <button
              type="button"
              className="icon-btn-dark"
              onClick={onLogout}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
            >
              <LogOut size={14} strokeWidth={1.85} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
