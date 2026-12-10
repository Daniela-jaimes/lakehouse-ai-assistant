import {
  AlertCircle,
  CheckCircle2,
  Info,
  Lightbulb,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import type { QueryRun } from '../types/stream';
import { formatDuration, formatModelName } from '../utils/format';

interface InsightsPanelProps {
  run: QueryRun;
  canRecalculate?: boolean;
  showMetrics?: boolean;
  baseDelayMs?: number;
  onRetry: (bypassCache: boolean) => void;
}

export type AnalysisBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'recommendation'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'table'; headers: string[]; rows: string[][] };

function isTableRowLine(line: string): boolean {
  const t = line.trim();
  return t.startsWith('|') && t.endsWith('|') && t.includes('|');
}

function isTableDividerLine(line: string): boolean {
  const t = line.trim();
  if (!t.includes('-')) return false;
  return /^\|?[\s:|-]+\|?$/.test(t);
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function looksNumericCell(cell: string): boolean {
  const cleaned = cell.replace(/\*\*/g, '').trim();
  return /^[-+$€]?\s*\d[\d.,\s]*(\s*(COP|%|M|B|k|K|u\.|unidades))?$/i.test(cleaned);
}

export function parseAnalysisBlocks(rawText: string): AnalysisBlock[] {
  const rawLines = rawText.split('\n');
  const blocks: AnalysisBlock[] = [];
  let i = 0;

  while (i < rawLines.length) {
    const trimmed = rawLines[i].trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Markdown table block (tolerates blank lines between rows from LLM streaming)
    if (isTableRowLine(trimmed)) {
      const tableLines: string[] = [];
      let j = i;
      while (j < rawLines.length) {
        const cur = rawLines[j].trim();
        if (!cur) {
          // Peek next non-empty line to see if table continues
          let k = j + 1;
          while (k < rawLines.length && !rawLines[k].trim()) k += 1;
          if (k < rawLines.length && (isTableRowLine(rawLines[k]) || isTableDividerLine(rawLines[k]))) {
            j = k;
            continue;
          }
          break;
        }
        if (isTableRowLine(cur) || isTableDividerLine(cur)) {
          tableLines.push(cur);
          j += 1;
        } else {
          break;
        }
      }

      const dataRows = tableLines
        .filter((line) => !isTableDividerLine(line))
        .map(splitTableCells)
        .filter((cells) => cells.some((c) => c.length > 0));

      if (dataRows.length >= 1) {
        const [headers, ...rows] = dataRows;
        blocks.push({ kind: 'table', headers, rows });
      }
      i = j;
      continue;
    }

    // Standalone divider line while streaming
    if (isTableDividerLine(trimmed)) {
      i += 1;
      continue;
    }

    // Heading
    if (/^#{1,3}\s+/.test(trimmed)) {
      blocks.push({ kind: 'heading', text: trimmed.replace(/^#{1,3}\s+/, '') });
      i += 1;
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < rawLines.length && /^[-*•]\s+/.test(rawLines[i].trim())) {
        items.push(rawLines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < rawLines.length && /^\d+[.)]\s+/.test(rawLines[i].trim())) {
        items.push(rawLines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push({ kind: 'ol', items });
      continue;
    }

    // Recommendation callout
    if (/^(\*\*)?recomendaci[oó]n(\*\*)?\s*:/i.test(trimmed)) {
      blocks.push({
        kind: 'recommendation',
        text: trimmed.replace(/^(\*\*)?recomendaci[oó]n(\*\*)?\s*:\s*/i, ''),
      });
      i += 1;
      continue;
    }

    // Plain paragraph
    blocks.push({ kind: 'paragraph', text: trimmed });
    i += 1;
  }

  return blocks;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return <strong key={idx}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code key={idx} className="insight-inline-code">
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      return <em key={idx}>{token.slice(1, -1)}</em>;
    }
    return <span key={idx}>{token}</span>;
  });
}

function renderStructuredAnalysis(rawText: string, blockBaseDelayMs = 110): ReactNode {
  const blocks = parseAnalysisBlocks(rawText);

  return blocks.map((block, idx) => {
    const fxStyle = {
      '--fx-base': `${blockBaseDelayMs}ms`,
      '--fx-step': '85ms',
      '--fx-i': Math.min(idx, 10),
    } as CSSProperties;

    switch (block.kind) {
      case 'heading':
        return (
          <h3 key={`h-${idx}`} className="insight-subheading fx-deep-item" style={fxStyle}>
            {renderInlineMarkdown(block.text)}
          </h3>
        );

      case 'paragraph':
        return (
          <p key={`p-${idx}`} className="insight-paragraph fx-deep-item" style={fxStyle}>
            {renderInlineMarkdown(block.text)}
          </p>
        );

      case 'recommendation':
        return (
          <div key={`rec-${idx}`} className="insight-callout fx-deep-item" style={fxStyle}>
            <span className="insight-callout-icon" aria-hidden="true">
              <Lightbulb size={15} strokeWidth={2} />
            </span>
            <div>
              <span className="insight-callout-label">Recomendación</span>
              <p>{renderInlineMarkdown(block.text)}</p>
            </div>
          </div>
        );

      case 'ul':
        return (
          <ul key={`ul-${idx}`} className="insights-list fx-deep-item" style={fxStyle}>
            {block.items.map((item, liIdx) => (
              <li key={liIdx}>
                <span className="insight-bullet" aria-hidden="true" />
                <span>{renderInlineMarkdown(item)}</span>
              </li>
            ))}
          </ul>
        );

      case 'ol':
        return (
          <ol key={`ol-${idx}`} className="insights-olist fx-deep-item" style={fxStyle}>
            {block.items.map((item, liIdx) => (
              <li key={liIdx}>
                <span className="insight-rank tabular-nums">{liIdx + 1}</span>
                <span>{renderInlineMarkdown(item)}</span>
              </li>
            ))}
          </ol>
        );

      case 'table': {
        const numericCols = block.headers.map((_, colIdx) =>
          block.rows.some((r) => r[colIdx] && looksNumericCell(r[colIdx])),
        );

        return (
          <div key={`tbl-${idx}`} className="insight-table-wrap fx-deep-item" style={fxStyle}>
            <table className="insight-table">
              <thead>
                <tr>
                  {block.headers.map((header, hIdx) => (
                    <th key={hIdx} className={numericCols[hIdx] ? 'is-num' : ''}>
                      {renderInlineMarkdown(header)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rIdx) => (
                  <tr key={rIdx} className={rIdx === 0 ? 'is-leader' : ''}>
                    {block.headers.map((_, cIdx) => {
                      const cell = row[cIdx] ?? '—';
                      return (
                        <td
                          key={cIdx}
                          className={numericCols[cIdx] ? 'is-num tabular-nums' : ''}
                        >
                          {cIdx === 0 && block.rows.length > 1 && (
                            <span
                              className={`insight-row-index tabular-nums ${rIdx === 0 ? 'is-first' : ''}`}
                            >
                              {rIdx + 1}
                            </span>
                          )}
                          <span>{renderInlineMarkdown(cell)}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
    }
  });
}

export function InsightsPanel({
  run,
  canRecalculate = false,
  showMetrics = true,
  baseDelayMs = 0,
  onRetry,
}: InsightsPanelProps) {
  const bodyText = run.analysisText || run.directAnswer || '';
  const isSinDatos = bodyText.trim().toUpperCase().startsWith('SIN_DATOS');
  const cleanText = isSinDatos ? bodyText.replace(/^SIN_DATOS:\s*/i, '') : bodyText;
  const isStreaming = run.status === 'streaming';

  return (
    <aside
      className="surface-card insights-card fx-deep-item"
      style={{ '--fx-base': `${baseDelayMs}ms`, '--fx-i': 0 } as CSSProperties}
      aria-label="Hallazgos del analista IA"
    >
      <div className="insights-header">
        <div className="insights-title-row">
          <span className="insights-mark" aria-hidden="true">
            <Sparkles size={15} strokeWidth={1.9} />
          </span>
          <h2 className="panel-heading">Hallazgos</h2>
        </div>

        {run.status === 'done' && canRecalculate && (
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => onRetry(true)}
            title="Volver a consultar en vivo sin caché"
          >
            <RotateCcw size={13} strokeWidth={1.85} />
            <span>Recalcular</span>
          </button>
        )}
      </div>

      <div className="insights-body">
        {run.error && (
          <div className="alert-banner alert-banner--error" role="alert">
            <AlertCircle size={17} strokeWidth={2} />
            <div className="alert-content">
              <strong>No se pudo completar la consulta ({run.error.code})</strong>
              <p>{run.error.message}</p>
              <button
                type="button"
                className="btn-secondary-sm"
                onClick={() => onRetry(true)}
              >
                <RefreshCw size={13} strokeWidth={2} />
                <span>Reintentar consulta</span>
              </button>
            </div>
          </div>
        )}

        {isSinDatos && (
          <div className="alert-banner alert-banner--info">
            <Info size={17} strokeWidth={2} />
            <div className="alert-content">
              <strong>Fuera del alcance del modelo Gold</strong>
              <p>{cleanText}</p>
            </div>
          </div>
        )}

        {!isSinDatos && cleanText && (
          <div className="insights-prose">
            {renderStructuredAnalysis(cleanText, baseDelayMs + 110)}
            {isStreaming && <span className="stream-caret" aria-hidden="true" />}
          </div>
        )}

        {!cleanText && !run.error && isStreaming && (
          <div className="insights-skeleton" aria-busy="true">
            <div className="skel-line w-90" />
            <div className="skel-line w-75" />
            <div className="skel-line w-85" />
            <div className="skel-line w-60" />
          </div>
        )}
      </div>

      {showMetrics && run.metrics && (
        <footer className="insights-footer tabular-nums">
          <span className="metric-chip">
            <CheckCircle2 size={12} strokeWidth={2} />
            {run.metrics.cached ? 'Caché LRU' : formatModelName(run.metrics.model)}
          </span>
          {run.verification && run.verification.checked > 0 && (
            <>
              <span className="metric-sep">·</span>
              <span
                className={`metric-chip ${run.verification.verified ? 'meta-pill--positive' : ''}`}
                title={`Cifras verificadas contra la tabla ejecutada en Neon (${run.verification.matched}/${run.verification.checked})`}
              >
                <ShieldCheck size={12} strokeWidth={2} />
                {run.verification.verified
                  ? `Cifras verificadas (${run.verification.matched}/${run.verification.checked})`
                  : `Verificadas ${run.verification.matched}/${run.verification.checked}`}
              </span>
            </>
          )}
          <span className="metric-sep">·</span>
          <span>{formatDuration(run.metrics.elapsed_ms)}</span>
          <span className="metric-sep">·</span>
          <span>{run.metrics.tokens_total.toLocaleString('es-CO')} tok</span>
        </footer>
      )}
    </aside>
  );
}
