import {
  BarChart3,
  Check,
  Code2,
  Copy,
  Download,
  ImageDown,
  ShieldAlert,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import Plotly from 'plotly.js-basic-dist-min';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { QueryRun } from '../types/stream';
import {
  downloadCsv,
  formatCellValue,
  formatColumnHeader,
  isCurrencyColumn,
  isPercentColumn,
} from '../utils/format';
import { PlotlyChart } from './PlotlyChart';

type ResultTab = 'chart' | 'table' | 'sql';

interface ResultsPanelProps {
  run: QueryRun;
  canViewSql?: boolean;
  theme?: 'dark' | 'light';
}

export function ResultsPanel({ run, canViewSql = true, theme = 'dark' }: ResultsPanelProps) {
  const hasChart = Boolean(run.chart);
  const hasTable = Boolean(run.table && run.table.columns.length > 0);
  const hasSql =
    canViewSql && Boolean(run.sql?.raw || run.sql?.executed || run.validations.length > 0);

  const [activeTab, setActiveTab] = useState<ResultTab>('chart');
  const [copiedSql, setCopiedSql] = useState(false);
  const [downloadingChart, setDownloadingChart] = useState(false);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (hasChart) {
      setActiveTab('chart');
    } else if (hasTable) {
      setActiveTab('table');
    } else if (hasSql) {
      setActiveTab('sql');
    } else {
      setActiveTab('chart');
    }
  }, [run.id, hasChart, hasTable, hasSql]);

  const rawSql =
    run.sql?.raw || run.validations[run.validations.length - 1]?.raw_sql || '';
  const executedSql =
    run.sql?.executed || run.validations[run.validations.length - 1]?.safe_sql || '';
  const lastValidation = run.validations[run.validations.length - 1];

  const handleCopySql = async () => {
    const textToCopy = rawSql || executedSql;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleExportCsv = () => {
    if (!run.table) return;
    const slug = run.question
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 42);
    downloadCsv(run.table.columns, run.table.rows, `${slug || 'lakehouse-resultado'}.csv`);
  };

  const handleDownloadChart = async () => {
    const root = chartWrapRef.current;
    if (!root || !run.chart) return;

    const title = run.chart.spec.title || run.question || 'grafica-lakehouse';
    const slug =
      title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 42) || 'grafica-lakehouse';

    const triggerDownload = (url: string) => {
      const link = document.createElement('a');
      link.href = url;
      link.download = `${slug}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    };

    setDownloadingChart(true);
    try {
      const plotlyEl = root.querySelector('.plotly-canvas') as HTMLElement | null;
      if (plotlyEl) {
        const exporter = Plotly as unknown as {
          toImage: (el: HTMLElement, opts: Record<string, unknown>) => Promise<string>;
        };
        const url = await exporter.toImage(plotlyEl, {
          format: 'png',
          width: 1200,
          height: 640,
          scale: 2,
        });
        triggerDownload(url);
        return;
      }

      const svgEl = root.querySelector('svg.hatched-chart-svg') as SVGSVGElement | null;
      if (!svgEl) return;

      const baseW = Number(svgEl.getAttribute('width')) || svgEl.clientWidth || 800;
      const baseH = Number(svgEl.getAttribute('height')) || svgEl.clientHeight || 294;
      const headerH = 44;
      const totalH = baseH + headerH;

      const cloned = svgEl.cloneNode(true) as SVGSVGElement;
      const ns = 'http://www.w3.org/2000/svg';
      cloned.setAttribute('xmlns', ns);
      cloned.setAttribute('width', String(baseW));
      cloned.setAttribute('height', String(totalH));
      cloned.setAttribute('viewBox', `0 0 ${baseW} ${totalH}`);

      const wrapper = document.createElementNS(ns, 'g');
      wrapper.setAttribute('transform', `translate(0, ${headerH})`);
      while (cloned.firstChild) {
        wrapper.appendChild(cloned.firstChild);
      }

      const isLight = theme === 'light';
      const styleEl = document.createElementNS(ns, 'style');
      styleEl.textContent = isLight
        ? '.hc-gridline{stroke:#e2e8f0;stroke-dasharray:2 3;}' +
          '.hc-avg-line{stroke:#1e3a5f;stroke-width:1.35;stroke-dasharray:3 3;}' +
          '.hc-y-tick,.hc-x-tick{font-family:Inter,sans-serif;font-size:11px;fill:#64748b;}' +
          '.hc-x-tick.is-active{fill:#0b1220;font-weight:700;}' +
          '.hc-avg-text{font-family:Inter,sans-serif;font-size:11px;font-weight:600;fill:#0f294a;}'
        : '.hc-gridline{stroke:rgba(148,184,232,0.16);stroke-dasharray:2 3;}' +
          '.hc-avg-line{stroke:#7dd3fc;stroke-width:1.35;stroke-dasharray:3 3;}' +
          '.hc-y-tick,.hc-x-tick{font-family:Inter,sans-serif;font-size:11px;fill:#9db4d0;}' +
          '.hc-x-tick.is-active{fill:#ffffff;font-weight:700;}' +
          '.hc-avg-text{font-family:Inter,sans-serif;font-size:11px;font-weight:600;fill:#e0f2fe;}';

      const bgRect = document.createElementNS(ns, 'rect');
      bgRect.setAttribute('width', '100%');
      bgRect.setAttribute('height', '100%');
      bgRect.setAttribute('rx', '16');
      bgRect.setAttribute('fill', isLight ? '#ffffff' : '#0b1220');

      const titleText = document.createElementNS(ns, 'text');
      titleText.setAttribute('x', '24');
      titleText.setAttribute('y', '28');
      titleText.setAttribute('fill', isLight ? '#0b1220' : '#f4f8ff');
      titleText.setAttribute('font-family', 'Plus Jakarta Sans, Inter, sans-serif');
      titleText.setAttribute('font-size', '15');
      titleText.setAttribute('font-weight', '700');
      titleText.textContent = title;

      cloned.appendChild(styleEl);
      cloned.appendChild(bgRect);
      cloned.appendChild(titleText);
      cloned.appendChild(wrapper);

      const serialized = new XMLSerializer().serializeToString(cloned);
      const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;

      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = baseW * 2;
          canvas.height = totalH * 2;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.scale(2, 2);
            ctx.drawImage(img, 0, 0, baseW, totalH);
            triggerDownload(canvas.toDataURL('image/png'));
          }
          resolve();
        };
        img.onerror = () => resolve();
        img.src = dataUrl;
      });
    } finally {
      setDownloadingChart(false);
    }
  };

  const panelTitle =
    activeTab === 'chart' && run.chart?.spec.title
      ? run.chart.spec.title
      : activeTab === 'table'
        ? 'Datos devueltos por Neon'
        : activeTab === 'sql'
          ? 'Consulta SQL validada'
          : 'Visualización de resultados';

  return (
    <section className="surface-card results-card" aria-label="Resultados de la consulta">
      <div className="results-header">
        <div className="results-title-group">
          <h2 className="panel-heading">{panelTitle}</h2>
          {run.table && (
            <span className="panel-subtitle tabular-nums">
              {run.table.total_rows > run.table.rows.length
                ? `Mostrando ${run.table.rows.length} de ${run.table.total_rows.toLocaleString('es-CO')} filas`
                : `${run.table.total_rows.toLocaleString('es-CO')} ${run.table.total_rows === 1 ? 'fila' : 'filas'} · esquema gold`}
            </span>
          )}
        </div>

        <div className="results-controls">
          <div className="segmented-tabs" role="tablist" aria-label="Vistas de resultado">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'chart'}
              className={`seg-tab ${activeTab === 'chart' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('chart')}
              disabled={!hasChart && run.status !== 'streaming'}
            >
              <BarChart3 size={14} strokeWidth={1.85} />
              <span>Gráfica</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'table'}
              className={`seg-tab ${activeTab === 'table' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('table')}
              disabled={!hasTable}
            >
              <Table2 size={14} strokeWidth={1.85} />
              <span>Tabla</span>
            </button>
            {canViewSql && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'sql'}
                className={`seg-tab ${activeTab === 'sql' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('sql')}
                disabled={!hasSql}
              >
                <Code2 size={14} strokeWidth={1.85} />
                <span>SQL</span>
              </button>
            )}
          </div>

          {activeTab === 'chart' && hasChart && (
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={() => void handleDownloadChart()}
              disabled={downloadingChart}
            >
              <ImageDown size={14} strokeWidth={1.85} />
              <span>{downloadingChart ? 'Generando...' : 'Descargar PNG'}</span>
            </button>
          )}

          {activeTab === 'table' && hasTable && (
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={handleExportCsv}
            >
              <Download size={14} strokeWidth={1.85} />
              <span>Exportar CSV</span>
            </button>
          )}

          {activeTab === 'sql' && (rawSql || executedSql) && (
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={handleCopySql}
            >
              {copiedSql ? <Check size={14} strokeWidth={2} /> : <Copy size={14} strokeWidth={1.85} />}
              <span>{copiedSql ? 'Copiado' : 'Copiar SQL'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="results-body">
        {activeTab === 'chart' && (
          <>
            {run.chart ? (
              <div ref={chartWrapRef} className="chart-export-root">
                <PlotlyChart
                  figure={run.chart.figure}
                  spec={run.chart.spec}
                  table={run.table}
                  theme={theme}
                />
              </div>
            ) : run.status === 'streaming' ? (
              <div className="chart-skeleton" aria-busy="true" aria-label="Generando visualización">
                <div className="skeleton-bars">
                  <span style={{ height: '42%' }} />
                  <span style={{ height: '76%' }} />
                  <span style={{ height: '58%' }} />
                  <span style={{ height: '92%' }} />
                  <span style={{ height: '66%' }} />
                  <span style={{ height: '48%' }} />
                </div>
                <p className="skeleton-caption">
                  Consultando la capa Gold y seleccionando la visualización más clara...
                </p>
              </div>
            ) : (
              <div className="empty-tab-state">
                <BarChart3 size={22} strokeWidth={1.6} />
                <p>
                  {hasTable
                    ? 'Esta consulta devolvió un indicador puntual o una estructura sin gráfica automática. Revisa la pestaña Tabla o SQL.'
                    : 'No se generó ninguna gráfica para esta consulta.'}
                </p>
              </div>
            )}
          </>
        )}

        {activeTab === 'table' && run.table && (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {run.table.columns.map((col) => {
                    const numeric =
                      run.table!.rows.some((r) => typeof r[col] === 'number') ||
                      isCurrencyColumn(col) ||
                      isPercentColumn(col);
                    return (
                      <th key={col} className={numeric ? 'is-num' : ''}>
                        {formatColumnHeader(col)}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {run.table.rows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className="fx-deep-item"
                    style={{
                      '--fx-base': '0ms',
                      '--fx-step': '35ms',
                      '--fx-i': Math.min(rIdx, 12),
                    } as CSSProperties}
                  >
                    {run.table!.columns.map((col) => {
                      const val = row[col];
                      const numeric = typeof val === 'number';
                      return (
                        <td key={col} className={numeric ? 'is-num tabular-nums' : ''}>
                          {formatCellValue(val, col)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'sql' && (
          <div className="sql-viewer">
            {lastValidation && (
              <div
                className={`sql-status-banner ${
                  lastValidation.status === 'ok' ? 'is-ok' : 'is-rejected'
                }`}
              >
                {lastValidation.status === 'ok' ? (
                  <>
                    <ShieldCheck size={16} strokeWidth={2} />
                    <span>
                      Validación AST <code>sqlglot</code> superada · Solo lectura en esquema <code>gold</code> con <code>LIMIT</code> forzado
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldAlert size={16} strokeWidth={2} />
                    <span>
                      Bloqueada por <code>sqlglot</code>: {lastValidation.error}
                    </span>
                  </>
                )}
              </div>
            )}

            {rawSql && (
              <div className="sql-block">
                <div className="sql-block-label">SQL generado por el agente</div>
                <pre className="sql-code">
                  <code>{rawSql}</code>
                </pre>
              </div>
            )}

            {executedSql && executedSql !== rawSql && (
              <div className="sql-block">
                <div className="sql-block-label">SQL envuelto y ejecutado en Neon (agent_ro)</div>
                <pre className="sql-code sql-code--secondary">
                  <code>{executedSql}</code>
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
