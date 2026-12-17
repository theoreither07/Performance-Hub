"use client";

import * as React from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { CATEGORICAL_PALETTE, CHART_GRIDLINE, CHART_AXIS, CHART_SURFACE } from "./chart-theme";

export interface TrendSeries {
  key: string;
  label: string;
  color?: string;
  /** Renders as a dashed reference/forecast line instead of a solid data line. */
  dashed?: boolean;
  /** Renders as a filled area (subtle wash) instead of a plain line. */
  area?: boolean;
}

interface TrendChartProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any[];
  series: TrendSeries[];
  xKey: string;
  height?: number;
  /** Recharts syncId — pairs this chart's hover/crosshair with other charts sharing the same id. */
  syncId?: string;
  xTickFormatter?: (value: string) => string;
  yTickFormatter?: (value: number) => string;
  /** Reverses the Y domain (e.g. pace: smaller seconds/km should read "higher" on the chart). */
  reverseY?: boolean;
  yDomain?: [number | "auto" | "dataMin", number | "auto" | "dataMax"];
  /** Suppresses the x-axis tick labels (used on the top chart of a stacked syncId pair). */
  hideXAxisLabels?: boolean;
  unit?: string;
  /** Formats the raw numeric value for tooltip display (e.g. seconds -> "5:20"). Falls back to the raw value + unit. */
  valueFormatter?: (value: number) => string;
  /**
   * Gleitender Durchschnitt ueber N Punkte als zweite, ruhige Linie (nur bei
   * genau einer Serie). Macht bei zappeligen Einzelwerten den Trend sichtbar.
   */
  rollingAvg?: number;
}

/** Runde Schrittweite (1/2/2.5/5 x 10^n) fuer ~4 Achsenintervalle. */
function niceStep(range: number): number {
  const raw = range / 4;
  if (!(raw > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const f = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return f * mag;
}

/**
 * Y-Bereich aus den Daten statt ab 0: Bei Pace (~330 s/km) oder Puls (~140 bpm)
 * gingen Schwankungen von +-10 sonst in einer flachen Linie unter.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function autoDomain(data: any[], keys: string[]): [number, number] | undefined {
  const vals: number[] = [];
  for (const d of data) for (const k of keys) {
    const v = d?.[k];
    if (typeof v === "number" && Number.isFinite(v)) vals.push(v);
  }
  if (vals.length === 0) return undefined;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = max - min;
  const pad = range > 0 ? range * 0.12 : Math.max(Math.abs(max) * 0.05, 1);
  let lo = min - pad;
  const hi = max + pad;
  if (min >= 0 && lo < 0) lo = 0;
  const step = niceStep(hi - lo);
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step];
}

function ChartTooltip({
  active,
  payload,
  label,
  unit,
  valueFormatter,
  labelFormatter,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number | string; color?: string }[];
  label?: string;
  unit?: string;
  valueFormatter?: (value: number) => string;
  labelFormatter?: (value: string) => string;
}) {
  if (!active || !payload?.length) return null;
  let shown = label;
  try { if (label && labelFormatter) shown = labelFormatter(label); } catch { /* Rohwert zeigen */ }
  const fmt = (v: number) => (valueFormatter ? valueFormatter(v) : `${Number.isInteger(v) ? v : v.toFixed(1)}${unit ?? ""}`);
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-sm">
      <p className="text-muted-foreground mb-1">{shown}</p>
      {payload.map((p, i) => (
        <p key={i} className="flex items-center gap-1.5 font-medium">
          <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: p.color }} />
          {typeof p.value === "number" ? fmt(p.value) : <>{p.value}{unit}</>}
          <span className="text-muted-foreground font-normal">{p.name}</span>
        </p>
      ))}
    </div>
  );
}

function ChartLegend({ series }: { series: TrendSeries[] }) {
  if (series.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground mt-1">
      {series.map((s, i) => (
        <span key={s.key} className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: s.color ?? CATEGORICAL_PALETTE[i % CATEGORICAL_PALETTE.length] }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/**
 * Shared single-axis line/area trend chart. Structurally single-Y-axis only —
 * there is no yAxisId prop, so a dual-axis overlay isn't representable here.
 * For two differently-scaled series, use two TrendChart instances with a
 * shared `syncId` instead (small multiples with synced hover/crosshair).
 */
export function TrendChart({
  data,
  series,
  xKey,
  height = 160,
  syncId,
  xTickFormatter,
  yTickFormatter,
  reverseY = false,
  yDomain,
  hideXAxisLabels = false,
  unit = "",
  valueFormatter,
  rollingAvg,
}: TrendChartProps) {
  // Optional: gleitender Durchschnitt als eigene Serie "__avg"
  const avgKey = "__avg";
  const withAvg = rollingAvg && rollingAvg > 1 && series.length === 1 && data.length > rollingAvg;
  const chartData = React.useMemo(() => {
    if (!withAvg) return data;
    const k = series[0].key;
    return data.map((d, i) => {
      const win = data.slice(Math.max(0, i - rollingAvg! + 1), i + 1)
        .map((x) => x?.[k]).filter((v): v is number => typeof v === "number");
      return { ...d, [avgKey]: win.length ? win.reduce((s, v) => s + v, 0) / win.length : null };
    });
  }, [data, series, withAvg, rollingAvg]);
  const allSeries: TrendSeries[] = withAvg
    ? [...series, { key: avgKey, label: `Ø ${rollingAvg} Werte`, color: series[0].color, dashed: true }]
    : series;

  const domain = React.useMemo(
    () => yDomain ?? autoDomain(chartData, allSeries.map((s) => s.key)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [yDomain, chartData, allSeries.map((s) => s.key).join("|")],
  );
  // Wenige Messpunkte (z. B. 8 Laeufe): Punkte zeigen, damit jeder Wert erkennbar ist
  const showDots = data.length <= 40;

  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={chartData} syncId={syncId} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="0" stroke={CHART_GRIDLINE} vertical={false} />
          <XAxis
            dataKey={xKey}
            tick={hideXAxisLabels ? false : { fill: CHART_AXIS, fontSize: 11 }}
            tickFormatter={xTickFormatter}
            axisLine={{ stroke: CHART_GRIDLINE }}
            tickLine={false}
            height={hideXAxisLabels ? 4 : undefined}
          />
          <YAxis
            tick={{ fill: CHART_AXIS, fontSize: 11 }}
            tickFormatter={yTickFormatter}
            axisLine={false}
            tickLine={false}
            width={yTickFormatter ? 52 : 40}
            reversed={reverseY}
            domain={domain}
            allowDataOverflow={false}
            tickCount={5}
          />
          <Tooltip
            content={<ChartTooltip unit={unit} valueFormatter={valueFormatter} labelFormatter={xTickFormatter} />}
            cursor={{ stroke: CHART_GRIDLINE }}
          />
          {allSeries.map((s, i) => {
            const isAvg = s.key === avgKey;
            const color = s.color ?? CATEGORICAL_PALETTE[i % CATEGORICAL_PALETTE.length];
            if (s.area) {
              return (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.1}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 5, strokeWidth: 2, stroke: CHART_SURFACE }}
                />
              );
            }
            return (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={color}
                strokeWidth={isAvg ? 2.5 : 2}
                strokeOpacity={withAvg && !isAvg ? 0.45 : 1}
                strokeDasharray={s.dashed ? "4 3" : undefined}
                dot={showDots && !isAvg ? { r: 2.5, fill: color, strokeWidth: 0 } : false}
                activeDot={isAvg ? false : { r: 5, strokeWidth: 2, stroke: CHART_SURFACE }}
                connectNulls
              />
            );
          })}
        </ComposedChart>
      </ResponsiveContainer>
      <ChartLegend series={allSeries} />
    </div>
  );
}
