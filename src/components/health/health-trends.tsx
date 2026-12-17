"use client";

/**
 * Trends (frueher Tab "Trends" auf /health, jetzt Teil von /health/leistung):
 * Serien, Lauf-/Rad-Profil, Pace vs. Puls, Lauf-Trends, Wochen-Insights,
 * Trainings der Woche, Tageswerte und alle Garmin-Zeitreihen.
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { de } from "@/lib/i18n/date-locale";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TrendChart, PRIMARY_SERIES_COLOR } from "@/components/charts";
import { StreaksCard } from "@/components/health/streaks-card";
import { PacePredictorCard } from "@/components/health/pace-predictor-card";
import { CyclingProfileCard } from "@/components/health/cycling-profile-card";
import { PaceHrTrendCard } from "@/components/health/pace-hr-trend-card";
import { RunningTrendsCard } from "@/components/health/running-trends-card";
import { WeeklyInsights } from "@/components/health/weekly-insights";
import { WorkoutsList } from "@/components/health/workouts-list";
import { TodayMetrics } from "@/components/health/today-metrics";

interface HealthResponse {
  metrics: Record<string, { date: string; value: number; meta: unknown }[]>;
}

const KIND_LABELS: Record<string, string> = {
  hrv_overnight: "HRV (nachts, ms)",
  sleep_minutes: "Schlaf (min)",
  sleep_score: "Schlaf-Score",
  body_battery_high: "Body Battery Max",
  body_battery_low: "Body Battery Min",
  rhr: "Resting HR (bpm)",
  vo2max: "VO2max",
  stress_avg: "Stress (avg)",
  steps: "Schritte",
  calories: "Kalorien",
  training_readiness: "Training Readiness",
};

export function HealthTrends() {
  const { data } = useQuery<HealthResponse>({
    queryKey: ["health-metrics", 30],
    queryFn: async () => {
      const res = await fetch("/api/health/metrics?days=30");
      if (!res.ok) throw new Error("health");
      return res.json();
    },
    staleTime: 10 * 60_000,
  });

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2 items-start">
        <PaceHrTrendCard />
        <RunningTrendsCard />
        <PacePredictorCard />
        <CyclingProfileCard />
      </div>
      <StreaksCard />
      <WeeklyInsights />
      <WorkoutsList days={7} title="Diese Woche" />
      <TodayMetrics />

      <details className="group rounded-lg border border-border/40 px-4 py-3">
        <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground select-none">
          Alle Health-Zeitreihen (30 Tage)
        </summary>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-3">
          {data && Object.entries(data.metrics).map(([kind, values]) => (
            <Card key={kind}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">{KIND_LABELS[kind] ?? kind}</CardTitle>
              </CardHeader>
              <CardContent>
                {values.length >= 2 && (
                  <TrendChart
                    data={values}
                    series={[{ key: "value", label: KIND_LABELS[kind] ?? kind, color: PRIMARY_SERIES_COLOR }]}
                    xKey="date"
                    height={130}
                    xTickFormatter={(d) => format(parseISO(d), "d.M.", { locale: de })}
                  />
                )}
                <div className="flex justify-between text-xs text-muted-foreground mt-1">
                  <span>{values.length > 0 ? format(parseISO(values[0].date), "d. MMM", { locale: de }) : ""}</span>
                  <span>Letzter: {values[values.length - 1]?.value.toFixed(1) ?? "—"}</span>
                  <span>{values.length > 0 ? format(parseISO(values[values.length - 1].date), "d. MMM", { locale: de }) : ""}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </details>
    </div>
  );
}
