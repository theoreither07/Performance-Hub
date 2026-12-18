"use client";

/**
 * Ernaehrung heute auf einen Blick: (1) Kalorien gegessen vs. noch offen bis zum Tagesziel,
 * (2) Makros gegessen vs. Ziel. Ziel = Garmin-Grundumsatz + aktive kcal + Ueberschuss
 * (siehe lib/nutrition/plan.ts), Zufuhr = MyFitnessPal (Stand letzter Sync, alle 2 h).
 */
import * as React from "react";
import { format, startOfWeek } from "date-fns";
import { Chart } from "react-chartjs-2";
import "@/components/charts/chartjs-setup";
import { PERF_BASE_OPTIONS } from "@/components/charts/chartjs-setup";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useNutritionPlan } from "@/components/health/nutrition-plan-card";

const EATEN = "#4f8f6f"; // Salbei (Akzent)
const OPEN = "#e4e3de"; // offen: neutrales Grau
const OVER = "#c98500"; // ueber Ziel
const MACRO_COLORS = { protein: "#3ecf8e", carbs: "#e0b93a", fat: "#a78bfa" } as const;

const n = (x: number) => Math.round(x).toLocaleString("de-AT");

export function TodayNutritionCharts() {
  const monday = format(startOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd");
  const todayKey = format(new Date(), "yyyy-MM-dd");
  const q = useNutritionPlan(monday);
  const p = q.data;
  const day = p && p.available ? p.days.find((d) => d.date === todayKey) ?? null : null;

  const eaten = {
    kcal: day?.intake?.kcal ?? 0,
    protein: day?.intake?.protein ?? 0,
    carbs: day?.intake?.carbs ?? 0,
    fat: day?.intake?.fat ?? 0,
  };
  const target = day?.target ?? null;
  const remaining = target ? target.kcal - eaten.kcal : 0;
  const over = remaining < 0;

  const donutData = React.useMemo(() => ({
    labels: over ? ["Ziel", "Über Ziel"] : ["Gegessen", "Noch offen"],
    datasets: [{
      data: over ? [target?.kcal ?? 0, -remaining] : [eaten.kcal, Math.max(0, remaining)],
      backgroundColor: over ? [EATEN, OVER] : [EATEN, OPEN],
      borderWidth: 0,
    }],
  }), [over, target?.kcal, eaten.kcal, remaining]);

  const donutOptions = React.useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    cutout: "72%",
    animation: { duration: 300 },
    plugins: {
      legend: { display: false },
      tooltip: { ...PERF_BASE_OPTIONS.plugins.tooltip, callbacks: { label: (i: { label?: string; raw: unknown }) => `${i.label}: ${n(Number(i.raw))} kcal` } },
    },
  }), []);

  const macros = target ? ([
    { key: "protein", label: "Protein", eaten: eaten.protein, goal: target.protein },
    { key: "carbs", label: "Kohlenhydrate", eaten: eaten.carbs, goal: target.carbs },
    { key: "fat", label: "Fett", eaten: eaten.fat, goal: target.fat },
  ] as const) : [];

  const barData = React.useMemo(() => ({
    labels: macros.map((m) => m.label),
    datasets: [
      // Ziel als heller Hintergrundbalken, gegessen darueber (gleiche Position)
      { label: "Ziel", data: macros.map((m) => m.goal), backgroundColor: OPEN, borderRadius: 4, grouped: false, barPercentage: 0.75 },
      { label: "Gegessen", data: macros.map((m) => m.eaten), backgroundColor: macros.map((m) => MACRO_COLORS[m.key]), borderRadius: 4, grouped: false, barPercentage: 0.45 },
    ],
  }), [macros]);

  const barOptions = React.useMemo(() => ({
    ...PERF_BASE_OPTIONS,
    indexAxis: "y" as const,
    interaction: { mode: "index" as const, intersect: false, axis: "y" as const },
    scales: {
      x: { ...PERF_BASE_OPTIONS.scales.x, grid: { display: true }, ticks: { callback: (v: number | string) => `${v} g` } },
      y: { grid: { display: false } },
    },
    plugins: {
      ...PERF_BASE_OPTIONS.plugins,
      legend: { display: false },
      tooltip: { ...PERF_BASE_OPTIONS.plugins.tooltip, callbacks: { label: (i: { dataset: { label?: string }; raw: unknown }) => `${i.dataset.label}: ${n(Number(i.raw))} g` } },
    },
  }), []);

  if (q.isLoading) return null;
  if (!p || !p.available || !day || !target) {
    return (
      <Card><CardContent className="py-4 text-sm text-muted-foreground">
        {p && !p.available ? `Tagesziel nicht berechenbar: ${p.reason}` : "Für heute gibt es noch kein Tagesziel."}
      </CardContent></Card>
    );
  }

  const nothingYet = !day.intake;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Card>
        <CardHeader className="pb-1"><CardTitle className="text-base">Kalorien heute</CardTitle></CardHeader>
        <CardContent>
          <div className="relative h-48">
            <Chart type="doughnut" data={donutData} options={donutOptions} />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-2xl font-semibold tabular-nums">{n(eaten.kcal)}</span>
              <span className="text-[11px] text-muted-foreground">von {n(target.kcal)} kcal</span>
              <span className={over ? "mt-1 text-xs font-medium text-amber-700" : "mt-1 text-xs font-medium text-primary"}>
                {over ? `${n(-remaining)} über Ziel` : `noch ${n(remaining)} offen`}
              </span>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            {nothingYet ? "Heute noch nichts in MyFitnessPal getrackt. " : ""}
            Ziel: Grundumsatz + aktive kcal {day.activeSource === "garmin" ? "laut Garmin" : "(Prognose, Garmin zählt noch)"} + {p.baseline.surplusKcal} kcal. Zufuhr: Stand letzter MyFitnessPal-Sync.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-1"><CardTitle className="text-base">Makros heute</CardTitle></CardHeader>
        <CardContent>
          <div className="h-40">
            <Chart type="bar" data={barData} options={barOptions} />
          </div>
          <ul className="mt-2 space-y-0.5 text-xs tabular-nums">
            {macros.map((m) => (
              <li key={m.key} className="flex justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: MACRO_COLORS[m.key] }} />
                  {m.label}
                </span>
                <span>
                  <span className="font-semibold">{n(m.eaten)}</span> / {n(m.goal)} g
                  <span className="text-muted-foreground"> · {m.goal - m.eaten > 0 ? `noch ${n(m.goal - m.eaten)}` : `+${n(m.eaten - m.goal)}`}</span>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
