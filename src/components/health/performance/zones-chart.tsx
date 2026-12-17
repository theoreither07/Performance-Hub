"use client";

/**
 * Zeit in Herzfrequenz-Zonen pro Woche — gestapelte Balken.
 * Zonen sind eine GEORDNETE Skala -> ordinale Ein-Farbton-Ramp (hell→dunkel),
 * kein Regenbogen. 1px Surface-Border trennt die Segmente sichtbar.
 */
import * as React from "react";
import { Chart } from "react-chartjs-2";
import type { TooltipItem } from "chart.js";
import "@/components/charts/chartjs-setup";
import { PERF_COLORS, PERF_BASE_OPTIONS } from "@/components/charts/chartjs-setup";
import type { WeekAggregate } from "@/lib/health/performance-stats";

const ZONE_LABELS = ["Z1 locker", "Z2 aerob", "Z3 tempo", "Z4 schwelle", "Z5 maximal"] as const;

function fmtWeek(key: string): string {
  return `${key.slice(8, 10)}.${key.slice(5, 7)}.`;
}

export function ZonesChart({ weeks }: { weeks: WeekAggregate[] }) {
  const data = React.useMemo(
    () => ({
      labels: weeks.map((w) => fmtWeek(w.weekStart)),
      datasets: ([1, 2, 3, 4, 5] as const).map((z, i) => ({
        label: ZONE_LABELS[i],
        data: weeks.map((w) => w.zones[`z${z}` as keyof WeekAggregate["zones"]]),
        backgroundColor: PERF_COLORS.zones[i],
        borderColor: PERF_COLORS.surface,
        borderWidth: 1,
        borderRadius: 2,
        barPercentage: 0.75,
        categoryPercentage: 0.85,
      })),
    }),
    [weeks],
  );

  const options = React.useMemo(
    () => ({
      ...PERF_BASE_OPTIONS,
      scales: {
        x: { ...PERF_BASE_OPTIONS.scales.x, stacked: true },
        y: {
          ...PERF_BASE_OPTIONS.scales.y,
          stacked: true,
          title: { display: true, text: "Minuten", color: "#898781" },
        },
      },
      plugins: {
        ...PERF_BASE_OPTIONS.plugins,
        tooltip: {
          ...PERF_BASE_OPTIONS.plugins.tooltip,
          callbacks: {
            label: (item: TooltipItem<"bar">) =>
              ` ${item.dataset.label}: ${Math.round(item.parsed.y ?? 0)} min`,
          },
        },
      },
    }),
    [],
  );

  return (
    <div className="h-56" role="img" aria-label="Zeit in Herzfrequenz-Zonen pro Woche">
      <Chart type="bar" data={data} options={options} />
    </div>
  );
}
