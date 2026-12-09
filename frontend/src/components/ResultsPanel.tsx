import {
  BarChart3,
  Check,
  Code2,
  Copy,
  Download,
  ShieldAlert,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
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
}

export function ResultsPanel({ run, canViewSql = true }: ResultsPanelProps) {
  const hasChart = Boolean(run.chart);
  const hasTable = Boolean(run.table && run.table.columns.length > 0);
  const hasSql =
    canViewSql && Boolean(run.sql?.raw || run.sql?.executed || run.validations.length > 0);

  const [activeTab, setActiveTab] = useState<ResultTab>('chart');
  const [copiedSql, setCopiedSql] = useState(false);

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
              <PlotlyChart
                figure={run.chart.figure}
                spec={run.chart.spec}
                table={run.table}
              />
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
                  <tr key={rIdx}>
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
