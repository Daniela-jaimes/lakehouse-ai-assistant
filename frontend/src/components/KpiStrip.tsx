import { ShieldCheck } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import type { QueryRun } from '../types/stream';
import { deriveKpis } from '../utils/format';

interface KpiStripProps {
  run: QueryRun;
  isAdmin?: boolean;
  baseDelayMs?: number;
}

export function KpiStrip({ run, isAdmin = true, baseDelayMs = 40 }: KpiStripProps) {
  const [showSecurityTip, setShowSecurityTip] = useState(false);
  const allCards = deriveKpis(run);
  const cards = isAdmin ? allCards : allCards.filter((c) => c.id !== 'metrics');
  if (cards.length === 0) return null;

  return (
    <section
      className={`kpi-grid kpi-grid--${cards.length}`}
      aria-label="Indicadores clave de la consulta"
    >
      {cards.map((card, index) => {
        const isSecurityCard = card.id === 'validation' || card.id === 'blocked';
        const surfaceClass = card.inverted
          ? 'kpi-card--dark'
          : isSecurityCard
            ? 'kpi-card--security'
            : index === 1
              ? 'kpi-card--accent'
              : 'kpi-card--stone';

        return (
          <article
            key={card.id}
            className={`kpi-card ${surfaceClass} fx-deep-item ${isSecurityCard ? 'kpi-card--interactive' : ''}`}
            style={{
              '--fx-base': `${baseDelayMs}ms`,
              '--fx-step': '135ms',
              '--fx-i': index,
            } as CSSProperties}
            onMouseEnter={isSecurityCard ? () => setShowSecurityTip(true) : undefined}
            onMouseLeave={isSecurityCard ? () => setShowSecurityTip(false) : undefined}
            onFocus={isSecurityCard ? () => setShowSecurityTip(true) : undefined}
            onBlur={isSecurityCard ? () => setShowSecurityTip(false) : undefined}
            onClick={isSecurityCard ? () => setShowSecurityTip((prev) => !prev) : undefined}
            tabIndex={isSecurityCard ? 0 : undefined}
          >
            <div className="kpi-card-top">
              <span className="kpi-label">
                {!isAdmin && isSecurityCard ? 'Protección de datos' : card.label}
              </span>
              {card.badge && (
                <span className={`kpi-badge kpi-badge--${card.badge.tone}`}>
                  {!isAdmin && card.badge.text === 'SELECT OK'
                    ? 'Protegida'
                    : card.badge.text}
                </span>
              )}
            </div>
            <div className="kpi-value tabular-nums" title={card.value}>
              {card.value}
            </div>
            <div className="kpi-subtext">
              {isSecurityCard ? (
                <span className="security-hint-inline">
                  <ShieldCheck size={12} strokeWidth={2} />
                  <span>
                    {isAdmin
                      ? `${card.subtext} · pasa el cursor`
                      : 'Solo lectura · pasa el cursor'}
                  </span>
                </span>
              ) : (
                card.subtext
              )}
            </div>

            {isSecurityCard && showSecurityTip && (
              <div className="security-popover" role="tooltip">
                <div className="security-popover-head">
                  <ShieldCheck size={14} strokeWidth={2} />
                  <span>
                    {isAdmin ? '¿Por qué es seguro?' : '¿Por qué tus datos están seguros?'}
                  </span>
                </div>

                {isAdmin ? (
                  <>
                    <div className="security-popover-row">
                      <span className="security-popover-key">AST sqlglot</span>
                      <span className="security-popover-val">Solo 1 SELECT en gold</span>
                    </div>
                    <div className="security-popover-row">
                      <span className="security-popover-key">Rol Neon</span>
                      <span className="security-popover-val">agent_ro (solo lectura · 15 s)</span>
                    </div>
                    <div className="security-popover-row">
                      <span className="security-popover-key">Límite</span>
                      <span className="security-popover-val">LIMIT 1000 forzado</span>
                    </div>
                  </>
                ) : (
                  <ul className="security-popover-plain">
                    <li>
                      <strong>Solo consulta cifras:</strong> el asistente únicamente lee reportes y nunca puede borrar ni cambiar datos.
                    </li>
                    <li>
                      <strong>Sin datos personales:</strong> la información consultada corresponde solo a ventas agregadas, sin correos ni nombres de clientes.
                    </li>
                    <li>
                      <strong>Uso controlado:</strong> cada respuesta tiene límite de tamaño y tiempo para cuidar la estabilidad del sistema.
                    </li>
                  </ul>
                )}
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
