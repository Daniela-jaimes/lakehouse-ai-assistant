import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChartSpec, TablePayload } from '../types/stream';
import {
  formatCellValue,
  formatColumnHeader,
  formatCompactCOP,
  isCurrencyColumn,
  isIdColumn,
  isPercentColumn,
} from '../utils/format';

interface HatchedBarChartProps {
  labels: string[];
  values: number[];
  spec: ChartSpec;
  table?: TablePayload | null;
  theme?: 'dark' | 'light';
}

export interface BarDatum {
  label: string;
  value: number;
  pctVsAvg: number | null;
  extraFields: { label: string; value: string }[];
}

function formatAxisTick(value: number, isMoney: boolean, isPct: boolean): string {
  if (value === 0) return isMoney ? '$0' : isPct ? '0%' : '0';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const prefix = isMoney ? '$' : '';
  const suffix = isPct ? '%' : '';

  if (abs >= 1_000_000_000) {
    return `${sign}${prefix}${(abs / 1_000_000_000).toLocaleString('es-CO', {
      maximumFractionDigits: 1,
    })}B${suffix}`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${prefix}${(abs / 1_000_000).toLocaleString('es-CO', {
      maximumFractionDigits: 1,
    })}M${suffix}`;
  }
  if (abs >= 1_000) {
    return `${sign}${prefix}${(abs / 1_000).toLocaleString('es-CO', {
      maximumFractionDigits: 0,
    })}k${suffix}`;
  }
  return `${sign}${prefix}${abs.toLocaleString('es-CO', { maximumFractionDigits: 1 })}${suffix}`;
}

function niceStep(roughStep: number): number {
  if (roughStep <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const frac = roughStep / exp;
  if (frac <= 1) return 1 * exp;
  if (frac <= 1.5) return 1.5 * exp;
  if (frac <= 2) return 2 * exp;
  if (frac <= 2.5) return 2.5 * exp;
  if (frac <= 5) return 5 * exp;
  return 10 * exp;
}

function niceUpperBound(maxVal: number): number {
  if (maxVal <= 0) return 10;
  const step = niceStep((maxVal * 1.15) / 4);
  return step * 4;
}

export function computeBarStats(
  values: number[],
  zoomWhenClustered = true,
): {
  avg: number;
  minVal: number;
  maxVal: number;
  maxIndex: number;
  lowerBound: number;
  upperBound: number;
  isClustered: boolean;
} {
  if (values.length === 0) {
    return {
      avg: 0,
      minVal: 0,
      maxVal: 0,
      maxIndex: 0,
      lowerBound: 0,
      upperBound: 10,
      isClustered: false,
    };
  }

  let sum = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;
  let maxIndex = 0;

  values.forEach((v, i) => {
    const safe = Number.isFinite(v) ? v : 0;
    sum += safe;
    if (safe < minVal) minVal = safe;
    if (safe > maxVal) {
      maxVal = safe;
      maxIndex = i;
    }
  });

  const avg = sum / values.length;
  const isClustered =
    values.length >= 2 &&
    minVal > 0 &&
    maxVal > minVal &&
    minVal / maxVal >= 0.72;

  if (zoomWhenClustered && isClustered) {
    const span = maxVal - minVal;
    const rawMin = Math.max(0, minVal - span * 1.45);
    const rawMax = maxVal + span * 0.85;
    const step = niceStep((rawMax - rawMin) / 4);
    const lowerBound = Math.max(0, Math.floor(rawMin / step) * step);
    const upperBound = lowerBound + step * 4;
    if (upperBound > maxVal && lowerBound < minVal) {
      return {
        avg,
        minVal,
        maxVal,
        maxIndex,
        lowerBound,
        upperBound,
        isClustered,
      };
    }
  }

  const upperBound = niceUpperBound(Math.max(maxVal, avg, 0));
  return {
    avg,
    minVal,
    maxVal,
    maxIndex,
    lowerBound: 0,
    upperBound,
    isClustered,
  };
}

export function HatchedBarChart({
  labels,
  values,
  spec,
  table,
  theme = 'dark',
}: HatchedBarChartProps) {
  const isLight = theme === 'light';
  const uid = useId().replace(/:/g, '');
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(640);
  const [zoomScale, setZoomScale] = useState(true);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const yCol = spec.y || 'valor';
  const isMoney = isCurrencyColumn(yCol);
  const isPct = isPercentColumn(yCol);

  const { avg, maxIndex, lowerBound, upperBound, isClustered } = useMemo(
    () => computeBarStats(values, zoomScale),
    [values, zoomScale],
  );

  useEffect(() => {
    setHoveredIndex(null);
    setZoomScale(true);
  }, [spec.title, labels.length]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.max(300, Math.round(el.clientWidth));
      setWidth(next);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const bars: BarDatum[] = useMemo(() => {
    const extraCols = (table?.columns || []).filter(
      (c) => c !== spec.x && c !== spec.y && !isIdColumn(c),
    );

    return labels.map((label, idx) => {
      const value = Number.isFinite(values[idx]) ? values[idx] : 0;
      const pctVsAvg = avg > 0 ? ((value - avg) / avg) * 100 : null;
      const row = table?.rows?.[idx];
      const extraFields = row
        ? extraCols.slice(0, 2).map((col) => ({
            label: formatColumnHeader(col),
            value: formatCellValue(row[col], col),
          }))
        : [];
      return { label, value, pctVsAvg, extraFields };
    });
  }, [labels, values, avg, table, spec.x, spec.y]);

  const height = 294;
  const padTop = 18;
  const padRight = 18;
  const padBottom = 36;
  const padLeft = 64;
  const plotW = Math.max(200, width - padLeft - padRight);
  const plotH = height - padTop - padBottom;
  const baselineY = padTop + plotH;
  const domainSpan = Math.max(upperBound - lowerBound, 1e-9);

  const valueToHeight = (val: number): number => {
    const ratio = Math.max(0, Math.min(1, (val - lowerBound) / domainSpan));
    return ratio * plotH;
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    value: lowerBound + domainSpan * ratio,
    y: baselineY - plotH * ratio,
  }));

  const count = Math.max(bars.length, 1);
  const step = plotW / count;
  const barWidth = Math.max(16, Math.min(38, step * 0.46));
  const rx = barWidth / 2;

  const avgY = baselineY - valueToHeight(avg);
  const avgPillText = `prom ${formatAxisTick(avg, isMoney, isPct)}`;
  const avgPillW = Math.max(76, avgPillText.length * 6.8 + 18);

  const highlightedIndex = hoveredIndex !== null ? hoveredIndex : maxIndex;
  const hoveredBar =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < bars.length
      ? bars[hoveredIndex]
      : null;

  const tooltipW = Math.min(276, Math.max(210, width - 16));
  const hoveredCenterX =
    hoveredIndex !== null ? padLeft + hoveredIndex * step + step / 2 : width / 2;
  const tooltipLeft = Math.max(8, Math.min(width - tooltipW - 8, hoveredCenterX - tooltipW / 2));

  const shortLabel = (text: string): string => {
    const maxChars = count > 9 ? 6 : count > 6 ? 10 : 14;
    return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
  };

  return (
    <div className="hatched-chart-wrap">
      {isClustered && (
        <div className="hc-scale-bar">
          <span className="hc-scale-note">
            {zoomScale
              ? `Escala enfocada desde ${formatAxisTick(lowerBound, isMoney, isPct)} para resaltar diferencias`
              : 'Escala completa desde cero'}
          </span>
          <div className="chart-mode-toggle" role="group" aria-label="Escala del eje Y">
            <button
              type="button"
              className={`chart-mode-btn ${zoomScale ? 'is-active' : ''}`}
              onClick={() => setZoomScale(true)}
            >
              Ajustada
            </button>
            <button
              type="button"
              className={`chart-mode-btn ${!zoomScale ? 'is-active' : ''}`}
              onClick={() => setZoomScale(false)}
            >
              Desde 0
            </button>
          </div>
        </div>
      )}

      <div
        className="hatched-chart-host"
        ref={hostRef}
        onMouseLeave={() => setHoveredIndex(null)}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="hatched-chart-svg"
          role="img"
          aria-label={spec.title || 'Gráfica de barras'}
        >
          <defs>
            <pattern
              id={`hatch-${uid}`}
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="8" height="8" fill={isLight ? '#eef2f7' : '#132038'} />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="8"
                stroke={isLight ? '#cbd5e1' : '#2c4770'}
                strokeWidth="3.2"
              />
            </pattern>

            <linearGradient id={`active-bar-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isLight ? '#1e3a5f' : '#60a5fa'} />
              <stop offset="52%" stopColor={isLight ? '#0f233d' : '#2563eb'} />
              <stop offset="100%" stopColor={isLight ? '#0b0d10' : '#1e3a8a'} />
            </linearGradient>
          </defs>

          {/* Horizontal dashed gridlines & Y ticks */}
          {ticks.map((t) => (
            <g key={t.ratio}>
              <line
                x1={padLeft}
                y1={t.y}
                x2={width - padRight}
                y2={t.y}
                className="hc-gridline"
              />
              <text
                x={padLeft - 10}
                y={t.y + 4}
                textAnchor="end"
                className="hc-y-tick tabular-nums"
              >
                {formatAxisTick(t.value, isMoney, isPct)}
              </text>
            </g>
          ))}

          {/* Average horizontal reference line */}
          {avg > lowerBound && (
            <line
              x1={padLeft}
              y1={avgY}
              x2={width - padRight}
              y2={avgY}
              className="hc-avg-line"
            />
          )}

          {/* Hatched / Active capsule bars */}
          {bars.map((bar, idx) => {
            const isHighlighted = idx === highlightedIndex;
            const cx = padLeft + idx * step + step / 2;
            const x = cx - barWidth / 2;
            const h = Math.max(barWidth, valueToHeight(bar.value));
            const y = baselineY - h;

            return (
              <g
                key={`${bar.label}-${idx}`}
                className={`hc-bar-group ${isHighlighted ? 'is-active' : ''}`}
                onMouseEnter={() => setHoveredIndex(idx)}
                onFocus={() => setHoveredIndex(idx)}
                onBlur={() => setHoveredIndex(null)}
                tabIndex={0}
                role="button"
                aria-label={`${bar.label}: ${formatCellValue(bar.value, yCol)}`}
              >
                {/* Generous invisible hit area for smooth hover */}
                <rect
                  x={padLeft + idx * step}
                  y={padTop}
                  width={step}
                  height={plotH + 28}
                  fill="transparent"
                />

                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={h}
                  rx={rx}
                  ry={rx}
                  fill={isHighlighted ? `url(#active-bar-${uid})` : `url(#hatch-${uid})`}
                  className="hc-bar-capsule"
                />

                {isHighlighted && (
                  <g className="hc-pin">
                    <circle
                      cx={cx}
                      cy={y + Math.min(rx, 15)}
                      r={9}
                      fill="rgba(255, 255, 255, 0.22)"
                    />
                    <circle
                      cx={cx}
                      cy={y + Math.min(rx, 15)}
                      r={4.5}
                      fill="#ffffff"
                    />
                  </g>
                )}

                <text
                  x={cx}
                  y={baselineY + 22}
                  textAnchor="middle"
                  className={`hc-x-tick ${isHighlighted ? 'is-active' : ''}`}
                >
                  {shortLabel(bar.label)}
                </text>
              </g>
            );
          })}

          {/* Average right-aligned pill badge */}
          {avg > lowerBound && (
            <g
              transform={`translate(${width - padRight - avgPillW - 4}, ${avgY - 12})`}
              className="hc-avg-badge"
            >
              <rect
                width={avgPillW}
                height={24}
                rx={7}
                fill={isLight ? '#ebf0f7' : '#132645'}
                stroke={isLight ? '#b8c9df' : '#60a5fa'}
                strokeWidth="1"
              />
              <text
                x={avgPillW / 2}
                y={15.5}
                textAnchor="middle"
                className="hc-avg-text tabular-nums"
              >
                {avgPillText}
              </text>
            </g>
          )}
        </svg>

        {/* Bottom dock for dark hover card — visible only while hovering/focusing a bar */}
        <div className="hc-tooltip-dock" aria-live="polite">
          {hoveredBar && (
            <div
              className="hc-tooltip hc-tooltip--bottom"
              style={{
                left: `${tooltipLeft}px`,
                width: `${tooltipW}px`,
              }}
            >
              <div className="hc-tooltip-head">
                <span className="hc-tooltip-title" title={hoveredBar.label}>
                  {hoveredBar.label}
                </span>
                {hoveredBar.pctVsAvg !== null && (
                  <span
                    className={`hc-tooltip-delta tabular-nums ${
                      hoveredBar.pctVsAvg >= 0 ? 'is-pos' : 'is-neg'
                    }`}
                  >
                    {hoveredBar.pctVsAvg >= 0 ? '+' : ''}
                    {hoveredBar.pctVsAvg.toFixed(1)}% vs prom
                  </span>
                )}
              </div>

              <div className="hc-tooltip-row">
                <span className="hc-tooltip-key">
                  {formatColumnHeader(spec.y_label || yCol)}
                </span>
                <span className="hc-tooltip-val tabular-nums">
                  {isMoney
                    ? formatCompactCOP(hoveredBar.value)
                    : formatCellValue(hoveredBar.value, yCol)}
                </span>
              </div>

              {hoveredBar.extraFields.map((field) => (
                <div className="hc-tooltip-row" key={field.label}>
                  <span className="hc-tooltip-key">{field.label}</span>
                  <span className="hc-tooltip-val tabular-nums">{field.value}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
