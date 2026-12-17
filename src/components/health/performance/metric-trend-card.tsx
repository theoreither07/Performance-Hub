"use client";

/**
 * Stat-Tile + Sparkline fuer einen Metrik-Trend (VO2max, Ruhepuls, Gewicht).
 * Eine Serie -> keine Legende, der Titel benennt die Serie; Wert + Delta
 * stehen als Text (Relief-Regel), die Linie ist Kontext.
 */
import * as React from "react";
import { Chart } from "react-chartjs-2";
import "@/components/charts/chartjs-setup";
import { PERF_COLORS, PERF_BASE_OPTIONS } from "@/components/charts/chartjs-setup";
import type { MetricPoint } from "@/lib/health/performance-stats";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface Props {
  title: string;
  unit: string;
  points: MetricPoint[];
  /** true wenn ein SINKENDER Wert gut ist (Ruhepuls, ggf. Gewicht). */
  lowerIsBetter?: boolean;
  decimals?: number;
}

export function MetricTrendCard({ title, unit, points, lowerIsBetter = false, decimals = 1 }: Props) {
  const latest = points.length ? points[points.length - 1] : null;
  const first = points.length > 1 ? points[0] : null;
  const delta = latest && first ? latest.value - first.value : null;
  const deltaGood = delta !== null && (lowerIsBetter ? delta <= 0 : delta >= 0);

  const data = React.useMemo(
    () => ({
      labels: points.map((p) => `${p.date.slice(8, 10)}.${p.date.slice(5, 7)}.`),
      datasets: [
        {
          label: title,
          data: points.map((p) => p.value),
          borderColor: PERF_COLORS.ctl,
          backgroundColor: "rgba(57,135,229,0.10)",
          // "start" statt true: Flaeche bis zur Achsen-Unterkante, die Achse muss dafuer nicht bei 0 beginnen
          fill: "start",
          borderWidth: 2,
          pointRadius: points.length <= 40 ? 2 : 0,
          pointHoverRadius: 4,
          tension: 0.3,
        },
      ],
    }),
    [points, title],
  );

  const options = React.useMemo(
    () => ({
      ...PERF_BASE_OPTIONS,
      plugins: { ...PERF_BASE_OPTIONS.plugins, legend: { display: false } },
      scales: {
        x: { ...PERF_BASE_OPTIONS.scales.x, ticks: { ...PERF_BASE_OPTIONS.scales.x.ticks, maxTicksLimit: 4 } },
        y: {
          ...PERF_BASE_OPTIONS.scales.y,
          beginAtZero: false,
          // etwas Luft ueber/unter der Linie, aber eng genug, dass kleine Aenderungen sichtbar sind
          grace: "15%",
          ticks: { ...PERF_BASE_OPTIONS.scales.y.ticks, maxTicksLimit: 5 },
        },
      },
    }),
    [],
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <div className="flex items-baseline gap-2">
          <span className="font-data text-2xl font-semibold">
            {latest ? latest.value.toFixed(decimals) : "–"}
          </span>
          <span className="text-xs text-muted-foreground">{unit}</span>
          {delta !== null && Math.abs(delta) >= 10 ** -decimals && (
            <span className={deltaGood ? "text-xs text-emerald-500" : "text-xs text-muted-foreground"}>
              {delta > 0 ? "+" : ""}
              {delta.toFixed(decimals)}
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {points.length > 1 ? (
          <div className="h-36">
            <Chart type="line" data={data} options={options} />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground py-8 text-center">Noch keine Daten im Zeitraum.</p>
        )}
      </CardContent>
    </Card>
  );
}
