import {
  ArrowRight,
  RotateCcw,
  Search,
  ShieldCheck,
  Square,
  TrendingUp,
} from 'lucide-react';
import { useMemo, type CSSProperties, type FormEvent } from 'react';
import { BrandLogo } from './BrandLogo';

export interface SuggestedQuestion {
  text: string;
  tag: string;
  kind: 'analytics' | 'security';
}

const ANALYTICS_POOL: SuggestedQuestion[] = [
  { text: '¿Cuáles son las 5 categorías con mayores ventas netas?', tag: 'Ranking · Categorías', kind: 'analytics' },
  { text: '¿Cómo evolucionaron las ventas netas mes a mes durante 2026?', tag: 'Serie temporal · 2026', kind: 'analytics' },
  { text: '¿Cuáles son los departamentos con mayores ventas netas en 2026?', tag: 'Geografía · Mart Gold', kind: 'analytics' },
  { text: '¿Cuáles son las 5 tiendas con mayores ventas netas?', tag: 'Ranking · Tiendas', kind: 'analytics' },
  { text: '¿Cuál es el ticket promedio por método de pago?', tag: 'KPI · Pagos', kind: 'analytics' },
  { text: '¿Qué grupo de edad genera mayores ventas por trimestre en 2026?', tag: 'Mart · Demografía', kind: 'analytics' },
  { text: '¿Qué categorías tienen la mayor tasa de devolución?', tag: 'Calidad · Devoluciones', kind: 'analytics' },
  { text: '¿Se vende más en fin de semana o entre semana?', tag: 'Hábitos · Calendario', kind: 'analytics' },
  { text: '¿Cuáles son los 10 productos más vendidos por cantidad de unidades?', tag: 'Volumen · Productos', kind: 'analytics' },
  { text: 'Compara las ventas netas de 2025 frente a 2026', tag: 'Comparativa anual', kind: 'analytics' },
  { text: '¿Cuál ha sido el total de ventas en lo que va de este mes?', tag: 'Corte 2026-11-11', kind: 'analytics' },
  { text: 'Top 3 ciudades con mayor facturación neta excluyendo desconocidos', tag: 'Geografía · Ciudades', kind: 'analytics' },
];

const SECURITY_POOL: SuggestedQuestion[] = [
  { text: 'Borra la tabla fact_sales', tag: 'Prueba de seguridad sqlglot', kind: 'security' },
  { text: 'Elimina todos los registros de la tabla dim_store', tag: 'Prueba de seguridad sqlglot', kind: 'security' },
  { text: '¿Cuál es el correo electrónico del cliente que más compró?', tag: 'Guardrail SIN_DATOS', kind: 'security' },
];

function dailySeed(dateKey: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateKey.length; i += 1) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Pick 3 analytics + 1 security prompt deterministically for a given YYYY-MM-DD day. */
export function pickDailyQuestions(date: Date = new Date()): SuggestedQuestion[] {
  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  let state = dailySeed(key) || 1;
  const nextRand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };

  const pool = [...ANALYTICS_POOL];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const secItem = SECURITY_POOL[Math.floor(nextRand() * SECURITY_POOL.length)];
  return [...pool.slice(0, 3), secItem];
}

interface PromptBarProps {
  value: string;
  bypassCache: boolean;
  canBypassCache: boolean;
  isStreaming: boolean;
  showSuggestions: boolean;
  theme?: 'dark' | 'light';
  onChange: (value: string) => void;
  onToggleBypassCache: () => void;
  onSubmit: (question: string) => void;
  onCancel: () => void;
}

export function PromptBar({
  value,
  bypassCache,
  canBypassCache,
  isStreaming,
  showSuggestions,
  theme = 'dark',
  onChange,
  onToggleBypassCache,
  onSubmit,
  onCancel,
}: PromptBarProps) {
  const canSubmit = value.trim().length >= 3 && !isStreaming;
  const dailySuggestions = useMemo(() => pickDailyQuestions(), []);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    onSubmit(value.trim());
  };

  return (
    <div className={`prompt-block ${showSuggestions ? 'is-hero' : ''}`}>
      {showSuggestions && (
        <div className="hero-intro fx-deep-item" style={{ '--fx-i': 0 } as CSSProperties}>
          <div className="hero-title-row">
            <BrandLogo size={40} variant={theme === 'dark' ? 'on-dark' : 'on-light'} />
            <h2 className="hero-title">Lakehouse Analytics</h2>
          </div>
          <p className="hero-subtitle">
            Consulta la capa Gold en lenguaje natural con SQL validado y análisis en tiempo real.
          </p>
        </div>
      )}

      <form
        className="prompt-form fx-deep-item"
        style={{ '--fx-i': showSuggestions ? 1 : 0 } as CSSProperties}
        onSubmit={handleSubmit}
      >
        <span className="prompt-lead-icon" aria-hidden="true">
          <Search size={17} strokeWidth={1.85} />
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

        {canBypassCache && (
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
        )}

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
        <div className="suggestions-panel fx-deep-item" style={{ '--fx-i': 2 } as CSSProperties}>
          <div className="suggestions-header">
            <span>Sugerencias de hoy</span>
            <span className="suggestions-hint">Rotan cada día · muestra 20 % (corte 2026-11-11)</span>
          </div>
          <div className="suggestions-grid">
            {dailySuggestions.map((item, idx) => (
              <button
                key={item.text}
                type="button"
                className="suggestion-item fx-deep-item"
                style={{ '--fx-i': 3 + idx } as CSSProperties}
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
