import { describe, expect, it } from 'vitest';
import { parseNdjsonChunk } from '../api/client';
import { authenticate } from '../auth/session';
import { computeBarStats } from '../components/HatchedBarChart';
import { parseAnalysisBlocks } from '../components/InsightsPanel';
import { pickDailyQuestions } from '../components/PromptBar';
import { createEmptyRun, reduceRunEvent } from '../types/stream';
import { buildCsvContent, deriveKpis, formatCompactCOP } from '../utils/format';

describe('NDJSON parser and run reducer', () => {
  it('parses partial chunks across boundaries cleanly', () => {
    const chunk1 = '{"type":"question","data":{"text":"Top 5","cached":false}}\n{"type":"con';
    const r1 = parseNdjsonChunk('', chunk1);
    expect(r1.events).toHaveLength(1);
    expect(r1.events[0].type).toBe('question');
    expect(r1.remaining).toBe('{"type":"con');

    const chunk2 = 'text","data":{"cag_cached":true,"rag_examples":2,"rag_glossary":1}}\n';
    const r2 = parseNdjsonChunk(r1.remaining, chunk2);
    expect(r2.events).toHaveLength(1);
    expect(r2.events[0].type).toBe('context');
    expect(r2.remaining).toBe('');
  });

  it('transitions architecture flow nodes across a full successful stream', () => {
    let run = createEmptyRun('r1', 'Top 5 categorías');
    run = reduceRunEvent(run, {
      type: 'question',
      data: { text: 'Top 5 categorías', cached: false },
    });
    expect(run.flow.frontend).toBe('done');
    expect(run.flow.context).toBe('active');

    run = reduceRunEvent(run, {
      type: 'context',
      data: { cag_cached: true, rag_examples: 2, rag_glossary: 0 },
    });
    expect(run.flow.context).toBe('done');
    expect(run.flow.pgvector).toBe('done');
    expect(run.flow.sqlAgent).toBe('active');

    run = reduceRunEvent(run, {
      type: 'sql_validation',
      data: {
        status: 'ok',
        raw_sql: 'SELECT category, SUM(net_amount) AS ventas FROM gold.fact_sales',
        safe_sql: 'SELECT * FROM (SELECT category, SUM(net_amount) AS ventas FROM gold.fact_sales) AS q LIMIT 1000',
        error: null,
      },
    });
    expect(run.flow.sqlAgent).toBe('done');
    expect(run.flow.neonGold).toBe('active');

    run = reduceRunEvent(run, {
      type: 'table',
      data: {
        columns: ['category', 'ventas_netas'],
        rows: [
          { category: 'Bebidas', ventas_netas: 188_000_000 },
          { category: 'Snacks', ventas_netas: 92_000_000 },
        ],
        total_rows: 2,
      },
    });

    run = reduceRunEvent(run, {
      type: 'chart',
      data: {
        spec: {
          chart_type: 'bar',
          x: 'category',
          y: 'ventas_netas',
          title: 'Ventas por categoría',
          x_label: 'Categoría',
          y_label: 'Ventas netas',
        },
        figure: { data: [], layout: {} },
      },
    });

    run = reduceRunEvent(run, { type: 'analysis_delta', data: 'Bebidas lidera ' });
    run = reduceRunEvent(run, { type: 'analysis_delta', data: 'con $188.000.000 COP.' });
    run = reduceRunEvent(run, {
      type: 'verification',
      data: { verified: true, checked: 1, matched: 1 },
    });
    run = reduceRunEvent(run, {
      type: 'metrics',
      data: {
        tokens_input: 900,
        tokens_output: 300,
        tokens_total: 1200,
        elapsed_ms: 1450,
        model: 'groq:openai/gpt-oss-120b',
        cached: false,
      },
    });
    run = reduceRunEvent(run, { type: 'done', data: {} });

    expect(run.status).toBe('done');
    expect(run.analysisText).toBe('Bebidas lidera con $188.000.000 COP.');
    expect(run.verification?.verified).toBe(true);
    expect(run.flow.charts).toBe('done');
    expect(run.flow.analyst).toBe('done');

    const kpis = deriveKpis(run);
    expect(kpis.length).toBeGreaterThanOrEqual(3);
    expect(kpis[0].inverted).toBe(true);
    expect(kpis[1].value).toBe('Bebidas');
  });

  it('marks sqlAgent and neonGold as error when sqlglot rejects a query', () => {
    let run = createEmptyRun('r2', 'Borra la tabla fact_sales');
    run = reduceRunEvent(run, {
      type: 'sql_validation',
      data: {
        status: 'rejected',
        raw_sql: 'DELETE FROM gold.fact_sales',
        safe_sql: null,
        error: 'only SELECT is allowed',
      },
    });
    expect(run.flow.sqlAgent).toBe('error');
    expect(run.flow.neonGold).toBe('error');
  });
});

describe('formatters and CSV export', () => {
  it('formats millions in COP concisely', () => {
    expect(formatCompactCOP(188_000_000)).toContain('M COP');
  });

  it('builds UTF-8 BOM CSV with proper RFC 4180 escaping', () => {
    const csv = buildCsvContent(
      ['category', 'note'],
      [{ category: 'Aseo, Hogar', note: 'Top "1"' }],
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"Aseo, Hogar","Top ""1"""');
  });

  it('computes hatched bar stats (average, leader index, nice upper bound)', () => {
    const stats = computeBarStats([18_000, 21_500, 29_100, 49_800]);
    expect(stats.avg).toBeCloseTo(29_600);
    expect(stats.maxIndex).toBe(3);
    expect(stats.lowerBound).toBe(0);
    expect(stats.isClustered).toBe(false);
    expect(stats.upperBound).toBeGreaterThanOrEqual(49_800);
  });

  it('auto-zooms lowerBound when bars are closely clustered so small gaps are clearly visible', () => {
    const stats = computeBarStats([686_730_000_000, 702_870_000_000], true);
    expect(stats.isClustered).toBe(true);
    expect(stats.lowerBound).toBeGreaterThan(600_000_000_000);
    expect(stats.lowerBound).toBeLessThan(686_730_000_000);
    expect(stats.upperBound).toBeGreaterThan(702_870_000_000);

    const zeroBased = computeBarStats([686_730_000_000, 702_870_000_000], false);
    expect(zeroBased.lowerBound).toBe(0);
  });

  it('parses markdown tables inside analyst insights even with blank lines between rows', () => {
    const md = [
      'Los departamentos líderes son:',
      '',
      '| Departamento | Ventas netas |',
      '',
      '|--------------|--------------|',
      '',
      '| Santander | $173.253.147.010 COP |',
      '',
      '| Bolívar | $89.482.812.190 COP |',
    ].join('\n');

    const blocks = parseAnalysisBlocks(md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].kind).toBe('paragraph');
    expect(blocks[1]).toEqual({
      kind: 'table',
      headers: ['Departamento', 'Ventas netas'],
      rows: [
        ['Santander', '$173.253.147.010 COP'],
        ['Bolívar', '$89.482.812.190 COP'],
      ],
    });
  });

  it('picks 4 daily questions deterministically per day and rotates across days', () => {
    const dayA1 = pickDailyQuestions(new Date(2026, 11, 9));
    const dayA2 = pickDailyQuestions(new Date(2026, 11, 9));
    const dayB = pickDailyQuestions(new Date(2026, 11, 10));

    expect(dayA1).toHaveLength(4);
    expect(dayA1.filter((q) => q.kind === 'security')).toHaveLength(1);
    expect(dayA1).toEqual(dayA2);
    expect(dayA1.map((q) => q.text)).not.toEqual(dayB.map((q) => q.text));
  });

  it('authenticates admin and user demo roles and rejects invalid credentials', () => {
    expect(authenticate('Admin', 'admin123')).toEqual({
      username: 'admin',
      displayName: 'Administrador',
      role: 'admin',
    });
    expect(authenticate('usuario', 'user123')).toEqual({
      username: 'usuario',
      displayName: 'Usuario Analista',
      role: 'user',
    });
    expect(authenticate('admin', 'wrong')).toBeNull();
  });
});
