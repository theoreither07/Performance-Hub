"use client";

/**
 * Das intervals.icu-Signatur-Chart: Fitness (CTL), Ermuedung (ATL) und Form (TSB)
 * als Linien ueber dem taeglichen Training-Load (Balken, de-emphasis).
 * Alle vier Serien teilen dieselbe Einheit (Load) — bewusst EINE y-Achse.
 */
import * as React from "react";
import { Chart } from "react-chartjs-2";
import "@/components/charts/chartjs-setup";
import { PERF_COLORS, PERF_BASE_OPTIONS } from "@/components/charts/chartjs-setup";
import type { DayLoadPoint } from "@/lib/health/performance-stats";

function fmtDate(key: string): string {
  return `${key.slice(8, 10)}.${key.slice(5, 7)}.`;
}

export function FitnessFormChart({ days }: { days: DayLoadPoint[] }) {
  const data = React.useMemo(() => {
    const labels = days.map((d) => fmtDate(d.date));
    return {
      labels,
      datasets: [
        {
          type: "line" as const,
          label: "Fitness (CTL)",
          data: days.map((d) => d.ctl),
          borderColor: PERF_COLORS.ctl,
          backgroundColor: PERF_COLORS.ctl,
          borderWidth: 2,
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.3,
          order: 1,
        },
        {
          type: "line" as const,
          label: "Ermüdung (ATL)",
          data: days.map((d) => d.atl),
          borderColor: PERF_COLORS.atl,
          backgroundColor: PERF_COLORS.atl,
          borderWidth: 2,
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.3,
          order: 2,
        },
        {
          type: "line" as const,
          label: "Form (TSB)",
          data: days.map((d) => d.tsb),
          borderColor: PERF_COLORS.tsb,
          backgroundColor: PERF_COLORS.tsb,
          borderWidth: 2,
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.3,
          order: 3,
        },
        {
          type: "bar" as const,
          label: "Tages-Load",
          data: days.map((d) => d.load),
          backgroundColor: PERF_COLORS.loadBar,
          borderRadius: 2,
          barPercentage: 0.7,
          categoryPercentage: 0.9,
          order: 4,
          // Eigene, unsichtbare Achse: einzelne harte Einheiten (Load 200+) druecken
          // sonst die CTL/ATL/TSB-Linien (meist 20-80) zu flachen Strichen zusammen.
          yAxisID: "yLoad",
        },
      ],
    };
  }, [days]);

  const options = React.useMemo(() => {
    const lines = days.flatMap((d) => [d.ctl, d.atl, d.tsb]).filter((v) => Number.isFinite(v));
    const lo = lines.length ? Math.min(...lines) : 0;
    const hi = lines.length ? Math.max(...lines) : 10;
    const pad = Math.max(3, (hi - lo) * 0.1);
    const maxLoad = Math.max(1, ...days.map((d) => d.load ?? 0));
    return {
      ...PERF_BASE_OPTIONS,
      scales: {
        ...PERF_BASE_OPTIONS.scales,
        y: {
          ...PERF_BASE_OPTIONS.scales.y,
          // Bereich nur aus den Linien (TSB kann negativ sein) -> Ausschlaege sichtbar
          min: Math.floor(Math.min(0, lo) - pad),
          max: Math.ceil(hi + pad),
          title: { display: true, text: "CTL / ATL / TSB", font: { size: 10 } },
        },
        yLoad: {
          position: "right" as const,
          display: false,
          beginAtZero: true,
          // Balken nehmen hoechstens das untere Drittel ein: Kontext, nicht Hauptsache
          max: maxLoad * 3,
          grid: { display: false },
        },
      },
    };
  }, [days]);

  return (
    <div className="h-72 sm:h-80" role="img" aria-label="Fitness, Ermüdung und Form über die Zeit">
      <Chart type="bar" data={data} options={options} />
    </div>
  );
}
