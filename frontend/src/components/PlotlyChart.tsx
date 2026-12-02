import Plotly from 'plotly.js-basic-dist-min';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChartSpec, PlotlyFigure, TablePayload } from '../types/stream';
import { HatchedBarChart } from './HatchedBarChart';

interface PlotlyChartProps {
  figure: PlotlyFigure;
  spec: ChartSpec;
  table?: TablePayload | null;
}

const PIE_PALETTE = ['#111210', '#3f423c', '#73766e', '#a7aaa2', '#d2d4cc', '#15803d'];

function extractSeries(
  figure: PlotlyFigure,
): { labels: string[]; values: number[] } | null {
  const first = figure.data?.[0];
  if (!first) return null;
  const rawX = Array.isArray(first.x) ? first.x : null;
  const rawY = Array.isArray(first.y) ? first.y : null;
  if (!rawX || !rawY || rawX.length === 0 || rawX.length !== rawY.length) return null;

  const labels = rawX.map((v) => String(v ?? ''));
  const values = rawY.map((v) => (typeof v === 'number' ? v : Number(v)));
  if (values.some((n) => !Number.isFinite(n))) return null;
  return { labels, values };
}

function stylePlotlyTraces(
  rawTraces: Record<string, unknown>[],
  chartType: ChartSpec['chart_type'],
): Record<string, unknown>[] {
  return rawTraces.map((trace) => {
    const next: Record<string, unknown> = { ...trace };

    if (chartType === 'bar') {
      const yArr = Array.isArray(trace.y) ? trace.y : [];
      const numericVals = yArr.map((v) => (typeof v === 'number' ? v : Number(v)));
      const maxVal = Math.max(...numericVals.filter((n) => Number.isFinite(n)), -Infinity);

      next.marker = {
        ...(typeof trace.marker === 'object' && trace.marker ? trace.marker : {}),
        color: numericVals.map((n) =>
          Number.isFinite(n) && n === maxVal ? '#111210' : '#d6d7d0',
        ),
        line: {
          color: numericVals.map((n) =>
            Number.isFinite(n) && n === maxVal ? '#111210' : '#bdbeb6',
          ),
          width: 1,
        },
      };
      next.hovertemplate = '<b>%{x}</b><br>%{y:,.2f}<extra></extra>';
    } else if (chartType === 'line') {
      next.type = 'scatter';
      next.mode = 'lines+markers';
      next.line = {
        color: '#111210',
        width: 2.5,
        shape: 'spline',
        smoothing: 0.45,
      };
      next.marker = {
        color: '#ffffff',
        size: 8,
        line: { color: '#111210', width: 2.2 },
      };
      next.fill = 'tozeroy';
      next.fillcolor = 'rgba(17, 18, 16, 0.055)';
      next.hovertemplate = '<b>%{x}</b><br>%{y:,.2f}<extra></extra>';
    } else if (chartType === 'scatter') {
      next.marker = {
        color: '#111210',
        size: 9,
        opacity: 0.85,
        line: { color: '#ffffff', width: 1.5 },
      };
    } else if (chartType === 'pie') {
      next.hole = 0.48;
      next.marker = {
        colors: PIE_PALETTE,
        line: { color: '#ffffff', width: 2 },
      };
      next.textinfo = 'label+percent';
      next.textposition = 'outside';
      next.hovertemplate = '<b>%{label}</b><br>%{value:,.2f} (%{percent})<extra></extra>';
    }

    return next;
  });
}

export function PlotlyChart({ figure, spec, table }: PlotlyChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const series = useMemo(() => extractSeries(figure), [figure]);

  const supportsHatched =
    (spec.chart_type === 'bar' || spec.chart_type === 'line') &&
    series !== null &&
    series.labels.length >= 2 &&
    series.labels.length <= 24;

  const [mode, setMode] = useState<'hatched' | 'plotly'>(
    supportsHatched ? 'hatched' : 'plotly',
  );

  useEffect(() => {
    setMode(supportsHatched ? 'hatched' : 'plotly');
  }, [supportsHatched, spec.title, spec.chart_type]);

  const activePlotlyType: ChartSpec['chart_type'] =
    spec.chart_type === 'bar' && mode === 'plotly' ? 'line' : spec.chart_type;

  useEffect(() => {
    if (mode === 'hatched' && supportsHatched) return;
    const el = containerRef.current;
    if (!el) return;

    const styledData = stylePlotlyTraces(figure.data || [], activePlotlyType);
    const baseLayout = figure.layout || {};
    const avg =
      series && series.values.length > 0
        ? series.values.reduce((acc, n) => acc + n, 0) / series.values.length
        : null;

    const layout: Record<string, unknown> = {
      ...baseLayout,
      title: undefined,
      autosize: true,
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      font: {
        family: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
        color: '#4e504b',
        size: 12,
      },
      margin:
        activePlotlyType === 'pie'
          ? { t: 24, r: 24, b: 24, l: 24 }
          : { t: 18, r: 18, b: 56, l: 64 },
      hoverlabel: {
        bgcolor: '#111210',
        bordercolor: '#111210',
        font: {
          family: 'Inter, sans-serif',
          color: '#f7f7f4',
          size: 12,
        },
      },
      ...(activePlotlyType !== 'pie'
        ? {
            shapes:
              avg !== null && avg > 0
                ? [
                    {
                      type: 'line',
                      xref: 'paper',
                      x0: 0,
                      x1: 1,
                      yref: 'y',
                      y0: avg,
                      y1: avg,
                      line: { color: '#b8bab2', width: 1.25, dash: 'dot' },
                    },
                  ]
                : [],
            xaxis: {
              ...(typeof baseLayout.xaxis === 'object' && baseLayout.xaxis
                ? (baseLayout.xaxis as Record<string, unknown>)
                : {}),
              showgrid: false,
              linecolor: '#e6e6e0',
              tickfont: { color: '#6c6e68', size: 11 },
              title: {
                text: spec.x_label || spec.x || '',
                font: { size: 11, color: '#6c6e68' },
                standoff: 12,
              },
              automargin: true,
            },
            yaxis: {
              ...(typeof baseLayout.yaxis === 'object' && baseLayout.yaxis
                ? (baseLayout.yaxis as Record<string, unknown>)
                : {}),
              gridcolor: '#ecece6',
              griddash: 'dot',
              zerolinecolor: '#deded7',
              tickfont: { color: '#6c6e68', size: 11 },
              title: {
                text: spec.y_label || spec.y || '',
                font: { size: 11, color: '#6c6e68' },
                standoff: 10,
              },
              automargin: true,
            },
          }
        : {
            showlegend: true,
            legend: {
              orientation: 'h',
              y: -0.1,
              font: { size: 11, color: '#4e504b' },
            },
          }),
    };

    const config: Record<string, unknown> = {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d', 'toggleSpikelines'],
    };

    void Plotly.react(el, styledData, layout, config);

    const observer = new ResizeObserver(() => {
      if (containerRef.current) {
        Plotly.Plots.resize(containerRef.current);
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      if (el) {
        Plotly.purge(el);
      }
    };
  }, [figure, spec, mode, supportsHatched, activePlotlyType, series]);

  return (
    <div className="chart-shell">
      {supportsHatched && (
        <div className="chart-mode-bar">
          <span className="chart-mode-hint">
            Pasa el cursor sobre cada barra para ver el detalle y la variación frente al promedio
          </span>
          <div className="chart-mode-toggle" role="group" aria-label="Estilo de gráfica">
            <button
              type="button"
              className={`chart-mode-btn ${mode === 'hatched' ? 'is-active' : ''}`}
              onClick={() => setMode('hatched')}
            >
              Barras
            </button>
            <button
              type="button"
              className={`chart-mode-btn ${mode === 'plotly' ? 'is-active' : ''}`}
              onClick={() => setMode('plotly')}
            >
              Línea
            </button>
          </div>
        </div>
      )}

      {mode === 'hatched' && supportsHatched && series ? (
        <HatchedBarChart
          labels={series.labels}
          values={series.values}
          spec={spec}
          table={table}
        />
      ) : (
        <div className="plotly-host">
          <div ref={containerRef} className="plotly-canvas" />
        </div>
      )}
    </div>
  );
}
