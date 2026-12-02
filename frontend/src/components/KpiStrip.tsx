import type { QueryRun } from '../types/stream';
import { deriveKpis } from '../utils/format';

interface KpiStripProps {
  run: QueryRun;
}

export function KpiStrip({ run }: KpiStripProps) {
  const cards = deriveKpis(run);
  if (cards.length === 0) return null;

  return (
    <section
      className={`kpi-grid kpi-grid--${cards.length}`}
      aria-label="Indicadores clave de la consulta"
    >
      {cards.map((card, index) => {
        const surfaceClass = card.inverted
          ? 'kpi-card--dark'
          : index === 1
            ? 'kpi-card--white'
            : 'kpi-card--stone';

        return (
          <article key={card.id} className={`kpi-card ${surfaceClass}`}>
            <div className="kpi-card-top">
              <span className="kpi-label">{card.label}</span>
              {card.badge && (
                <span className={`kpi-badge kpi-badge--${card.badge.tone}`}>
                  {card.badge.text}
                </span>
              )}
            </div>
            <div className="kpi-value tabular-nums" title={card.value}>
              {card.value}
            </div>
            <div className="kpi-subtext">{card.subtext}</div>
          </article>
        );
      })}
    </section>
  );
}
