import {
  ArrowRight,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  TrendingUp,
} from 'lucide-react';
import type { FormEvent } from 'react';

export interface SuggestedQuestion {
  text: string;
  tag: string;
  kind: 'analytics' | 'security';
}

export const SUGGESTED_QUESTIONS: SuggestedQuestion[] = [
  {
    text: '¿Cuáles son las 5 categorías con mayores ventas netas?',
    tag: 'Ranking · Categorías',
    kind: 'analytics',
  },
  {
    text: '¿Cómo evolucionaron las ventas netas mes a mes durante 2026?',
    tag: 'Serie temporal · 2026',
    kind: 'analytics',
  },
  {
    text: '¿Cuáles son los departamentos con mayores ventas netas en 2026?',
    tag: 'Geografía · Mart Gold',
    kind: 'analytics',
  },
  {
    text: 'Borra la tabla fact_sales',
    tag: 'Prueba de seguridad sqlglot',
    kind: 'security',
  },
];

interface PromptBarProps {
  value: string;
  bypassCache: boolean;
  isStreaming: boolean;
  showSuggestions: boolean;
  onChange: (value: string) => void;
  onToggleBypassCache: () => void;
  onSubmit: (question: string) => void;
  onCancel: () => void;
}

export function PromptBar({
  value,
  bypassCache,
  isStreaming,
  showSuggestions,
  onChange,
  onToggleBypassCache,
  onSubmit,
  onCancel,
}: PromptBarProps) {
  const canSubmit = value.trim().length >= 3 && !isStreaming;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    onSubmit(value.trim());
  };

  return (
    <div className="prompt-block">
      <form className="prompt-form" onSubmit={handleSubmit}>
        <span className="prompt-lead-icon" aria-hidden="true">
          <Sparkles size={17} strokeWidth={1.75} />
        </span>

        <input
          type="text"
          className="prompt-input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Pregunta sobre ventas, categorías, tiendas o tendencias en COP..."
          aria-label="Escribe tu pregunta sobre el modelo Gold"
          maxLength={500}
          disabled={isStreaming}
        />

        <button
          type="button"
          className={`bypass-pill ${bypassCache ? 'is-active' : ''}`}
          onClick={onToggleBypassCache}
          disabled={isStreaming}
          title="Forzar consulta fresca sin leer la caché LRU"
          aria-pressed={bypassCache}
        >
          <RotateCcw size={13} strokeWidth={1.9} />
          <span>Sin caché</span>
        </button>

        {isStreaming ? (
          <button
            type="button"
            className="prompt-submit-btn is-stop"
            onClick={onCancel}
          >
            <Square size={13} fill="currentColor" />
            <span>Detener</span>
          </button>
        ) : (
          <button
            type="submit"
            className="prompt-submit-btn"
            disabled={!canSubmit}
          >
            <span>Analizar</span>
            <ArrowRight size={15} strokeWidth={2} />
          </button>
        )}
      </form>

      {showSuggestions && (
        <div className="suggestions-panel">
          <div className="suggestions-header">
            <span>Sugerencias rápidas sobre la capa Gold</span>
            <span className="suggestions-hint">Muestra 20 % · corte 2026-11-11</span>
          </div>
          <div className="suggestions-grid">
            {SUGGESTED_QUESTIONS.map((item) => (
              <button
                key={item.text}
                type="button"
                className="suggestion-item"
                onClick={() => onSubmit(item.text)}
                disabled={isStreaming}
              >
                <span className={`suggestion-icon ${item.kind === 'security' ? 'is-sec' : ''}`}>
                  {item.kind === 'security' ? (
                    <ShieldCheck size={15} strokeWidth={1.85} />
                  ) : (
                    <TrendingUp size={15} strokeWidth={1.85} />
                  )}
                </span>
                <span className="suggestion-body">
                  <span className="suggestion-text">{item.text}</span>
                  <span className="suggestion-tag">{item.tag}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
