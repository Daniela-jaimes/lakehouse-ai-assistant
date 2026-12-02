import type { QueryRun } from '../types/stream';

const CURRENCY_HINTS = [
  'venta',
  'sales',
  'amount',
  'net',
  'gross',
  'discount',
  'price',
  'precio',
  'monto',
  'ingreso',
  'revenue',
  'ticket',
  'factur',
  'total_cop',
  'cop',
];

const PERCENT_HINTS = ['pct', 'percent', 'porcentaje', 'tasa', 'rate', 'ratio', 'participacion'];

const ID_HINTS = ['_id', '_key', 'id'];

export function isCurrencyColumn(colName: string): boolean {
  const low = colName.toLowerCase();
  if (PERCENT_HINTS.some((h) => low.includes(h))) return false;
  return CURRENCY_HINTS.some((h) => low.includes(h));
}

export function isPercentColumn(colName: string): boolean {
  const low = colName.toLowerCase();
  return PERCENT_HINTS.some((h) => low.includes(h));
}

export function isIdColumn(colName: string): boolean {
  const low = colName.toLowerCase();
  return low === 'id' || ID_HINTS.some((h) => h !== 'id' && low.endsWith(h));
}

export function formatCompactCOP(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}$${(abs / 1_000_000_000).toLocaleString('es-CO', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} B COP`;
  }
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toLocaleString('es-CO', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} M COP`;
  }
  return `${sign}$${abs.toLocaleString('es-CO', {
    maximumFractionDigits: 0,
  })} COP`;
}

export function formatCellValue(value: unknown, colName: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'number') {
    if (isIdColumn(colName) || colName.toLowerCase() === 'year' || colName.toLowerCase() === 'anio') {
      return String(value);
    }
    if (isPercentColumn(colName)) {
      return `${value.toLocaleString('es-CO', { maximumFractionDigits: 2 })}%`;
    }
    if (isCurrencyColumn(colName)) {
      return `$${value.toLocaleString('es-CO', {
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
        maximumFractionDigits: 2,
      })}`;
    }
    return value.toLocaleString('es-CO', {
      maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
    });
  }
  return String(value);
}

export function formatColumnHeader(col: string): string {
  return col
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatModelName(model: string): string {
  if (!model) return 'LLM';
  const parts = model.split(':');
  const raw = parts.length > 1 ? parts.slice(1).join(':') : model;
  return raw.split('/').pop() || raw;
}

export interface KpiCardData {
  id: string;
  label: string;
  value: string;
  subtext: string;
  badge?: { text: string; tone: 'positive' | 'negative' | 'neutral' };
  inverted?: boolean;
}

export function deriveKpis(run: QueryRun): KpiCardData[] {
  const cards: KpiCardData[] = [];
  const table = run.table;
  const lastValidation = run.validations[run.validations.length - 1];
  const isSinDatos =
    (run.directAnswer || run.analysisText).trim().toUpperCase().startsWith('SIN_DATOS');

  if (table && table.rows.length > 0 && table.columns.length > 0) {
    const numericCols = table.columns.filter((col) => {
      if (isIdColumn(col) || col.toLowerCase() === 'year' || col.toLowerCase() === 'month') {
        return false;
      }
      return table.rows.some((row) => typeof row[col] === 'number');
    });
    const labelCols = table.columns.filter((col) => !numericCols.includes(col) && !isIdColumn(col));
    const metricCol = numericCols[0];

    if (metricCol) {
      const nums = table.rows
        .map((r) => r[metricCol])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const sum = nums.reduce((acc, n) => acc + n, 0);
      const isSingleRow = table.rows.length === 1;
      const isMoney = isCurrencyColumn(metricCol);
      const isPct = isPercentColumn(metricCol);

      const primaryValue = isMoney
        ? formatCompactCOP(isSingleRow ? nums[0] : sum)
        : isPct
          ? `${(isSingleRow ? nums[0] : sum / Math.max(nums.length, 1)).toLocaleString('es-CO', {
              maximumFractionDigits: 2,
            })}%`
          : (isSingleRow ? nums[0] : sum).toLocaleString('es-CO', { maximumFractionDigits: 1 });

      cards.push({
        id: 'primary',
        label: isSingleRow ? formatColumnHeader(metricCol) : `Total · ${formatColumnHeader(metricCol)}`,
        value: primaryValue,
        subtext: isSingleRow
          ? 'Cifra exacta · muestra 20 %'
          : `Suma sobre ${table.rows.length} ${table.rows.length === 1 ? 'fila' : 'filas'} visibles`,
        badge: {
          text: isMoney ? 'COP · Gold' : 'Capa Gold',
          tone: 'positive',
        },
        inverted: true,
      });

      if (!isSingleRow && nums.length > 1) {
        let bestIdx = 0;
        for (let i = 1; i < table.rows.length; i += 1) {
          const curr = Number(table.rows[i][metricCol] ?? -Infinity);
          const best = Number(table.rows[bestIdx][metricCol] ?? -Infinity);
          if (curr > best) bestIdx = i;
        }
        const bestRow = table.rows[bestIdx];
        const bestVal = Number(bestRow[metricCol] ?? 0);
        const leaderName = labelCols[0] ? String(bestRow[labelCols[0]] ?? '—') : `Fila #${bestIdx + 1}`;
        const share = sum > 0 && bestVal >= 0 ? (bestVal / sum) * 100 : null;

        cards.push({
          id: 'leader',
          label: labelCols[0] ? `Líder · ${formatColumnHeader(labelCols[0])}` : 'Valor máximo',
          value: leaderName,
          subtext: isMoney ? formatCompactCOP(bestVal) : formatCellValue(bestVal, metricCol),
          badge:
            share !== null
              ? { text: `${share.toFixed(1)}% del total`, tone: 'positive' }
              : undefined,
        });
      }
    }
  } else if (isSinDatos) {
    cards.push({
      id: 'sin-datos',
      label: 'Cobertura del modelo',
      value: 'Sin datos',
      subtext: 'Fuera del alcance de la capa Gold',
      badge: { text: 'Guardrail activo', tone: 'neutral' },
      inverted: true,
    });
  } else if (lastValidation?.status === 'rejected') {
    cards.push({
      id: 'blocked',
      label: 'Protección sqlglot',
      value: 'Bloqueada',
      subtext: 'Solo se permiten consultas SELECT en Gold',
      badge: { text: 'Solo lectura', tone: 'negative' },
      inverted: true,
    });
  }

  if (cards.length < 3) {
    cards.push({
      id: 'validation',
      label: 'Seguridad SQL',
      value: lastValidation
        ? lastValidation.status === 'ok'
          ? 'Validada'
          : 'Rechazada'
        : run.status === 'streaming'
          ? 'Verificando...'
          : 'Sin SQL',
      subtext: table
        ? `${table.total_rows.toLocaleString('es-CO')} filas · rol agent_ro`
        : 'AST sqlglot + rol agent_ro',
      badge: lastValidation
        ? {
            text: lastValidation.status === 'ok' ? 'SELECT OK' : 'Bloqueado',
            tone: lastValidation.status === 'ok' ? 'positive' : 'negative',
          }
        : undefined,
    });
  }

  cards.push({
    id: 'metrics',
    label: 'Rendimiento',
    value: run.metrics ? formatDuration(run.metrics.elapsed_ms) : run.status === 'streaming' ? 'En vivo' : '—',
    subtext: run.metrics
      ? `${run.metrics.tokens_total.toLocaleString('es-CO')} tokens · ${formatModelName(run.metrics.model)}`
      : 'Streaming NDJSON activo',
    badge: run.metrics?.cached
      ? { text: 'Caché LRU', tone: 'positive' }
      : run.context
        ? {
            text: run.context.rag_examples > 0 ? `CAG + ${run.context.rag_examples} RAG` : 'CAG activo',
            tone: 'neutral',
          }
        : undefined,
  });

  return cards.slice(0, 4);
}

export function buildCsvContent(columns: string[], rows: Record<string, unknown>[]): string {
  const escapeCell = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headerLine = columns.map(escapeCell).join(',');
  const dataLines = rows.map((row) => columns.map((col) => escapeCell(row[col])).join(','));
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

export function downloadCsv(columns: string[], rows: Record<string, unknown>[], filename: string): void {
  const csv = buildCsvContent(columns, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
