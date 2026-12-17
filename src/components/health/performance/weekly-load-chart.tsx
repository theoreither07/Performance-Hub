"use client";

/**
 * Wochen-Load-Balken (eine Serie, sequentielles Blau — keine Legende noetig,
 * der Titel benennt die Serie). Monotonie/Strain stehen im Tooltip, nicht als
 * zweite Achse (Anti-Pattern).
 */
import * as React from "react";
import { Chart } from "react-chartjs-2";
import "@/components/charts/chartjs-setup";
import { PERF_COLORS, PERF_BASE_OPTIONS } from "@/components/charts/chartjs-setup";
import type { WeekAggregate } from "@/lib/health/performance-stats";

function fmtWeek(key: string): string {
  return `${key.slice(8, 10)}.${key.slice(5, 7)}.`;
}

export function WeeklyLoadChart({ weeks }: { weeks: WeekAggregate[] }) {
  const data = React.useMemo(
    () => ({
      labels: weeks.map((w) => fmtWeek(w.weekStart)),
      datasets: [
        {
          label: "Wochen-Load",
          data: weeks.map((w) => w.load),
          backgroundColor: PERF_COLORS.ctl,
          borderRadius: 4,
          barPercentage: 0.75,
          categoryPercentage: 0.85,
        },
      ],
    }),
    [weeks],
  );

  const options = React.useMemo(
    () => ({
      ...PERF_BASE_OPTIONS,
      plugins: {
        ...PERF_BASE_OPTIONS.plugins,
        legend: { display: false },
        tooltip: {
          ...PERF_BASE_OPTIONS.plugins.tooltip,
          callbacks: {
            afterBody: (items: { dataIndex: number }[]) => {
              const w = weeks[items[0]?.dataIndex ?? 0];
              if (!w) return "";
              const lines = [
                `${w.sessions} Einheiten · ${w.durationH} h`,
                w.distanceKm > 0 ? `${w.distanceKm} km` : null,
                w.monotony !== null ? `Monotonie ${w.monotony} · Strain ${w.strain}` : null,
              ];
              return lines.filter(Boolean).join("\n");
            },
          },
        },
      },
    }),
    [weeks],
  );

  return (
    <div className="h-56" role="img" aria-label="Trainings-Load pro Woche">
      <Chart type="bar" data={data} options={options} />
    </div>
  );
}
