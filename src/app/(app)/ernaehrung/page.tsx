"use client";

/**
 * Ernaehrung — MyFitnessPal-Zufuhr + Garmin-Verbrauch + Gewicht.
 * Makro-Saeulen, Kalorien der letzten Tage, Wochen-Rueckblick (Defizit/Ueberschuss)
 * und eine daten-basierte kcal-Empfehlung (Gewichtstrend vs. bilanziertes Defizit).
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Flame, Utensils, TrendingUp, TrendingDown, Minus, Scale } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { format, parseISO } from "date-fns";
import { de } from "@/lib/i18n/date-locale";
import { Chart } from "react-chartjs-2";
import "@/components/charts/chartjs-setup";
import { PERF_BASE_OPTIONS } from "@/components/charts/chartjs-setup";
import { cn } from "@/lib/utils/cn";
import { NutritionPlanCard } from "@/components/health/nutrition-plan-card";
import { TodayNutritionCharts } from "@/components/health/today-nutrition-charts";
import { entryAge } from "@/lib/nutrition/freshness";

interface NDay {
  date: string;
  caloriesIn: number | null; caloriesOut: number | null; balance: number | null;
  protein: number | null; carbs: number | null; fat: number | null;
  sugar: number | null; fiber: number | null; weightKg: number | null;
}
interface NWeek {
  weekStart: string; weekEnd: string; daysLogged: number;
  intakeAvg: number | null; outAvg: number | null; netBalance: number | null;
  balanceAvgPerDay: number | null; inDeficit: boolean | null;
  weightStart: number | null; weightEnd: number | null; weightChange: number | null;
}
interface NResp {
  days: NDay[];
  forecast: { avgTdee: number | null; avgIntake: number | null; avgBalance: number | null };
  weeks: NWeek[];
  recommendation: { headline: string; detail: string; direction: "more" | "less" | "hold"; suggestedDeltaKcal: number } | null;
  proteinTargetG: number | null;
  latestWeightKg: number | null;
}

const P_COLOR = "#3ecf8e"; // Protein
const C_COLOR = "#e0b93a"; // Carbs
const F_COLOR = "#a78bfa"; // Fat
const IN_COLOR = "#FDBA74"; // Kalorien rein
const OUT_COLOR = "#4f8f6f"; // Kalorien raus
const W_COLOR = "#4a90d9"; // Gewicht

const fmtD = (d: string) => format(parseISO(d), "d.M.", { locale: de });
const kcal = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n).toLocaleString("de-AT")}`);

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "warn" | "muted" }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn("font-data mt-1 text-xl font-semibold tabular-nums",
        tone === "good" && "text-emerald-700", tone === "warn" && "text-amber-700")}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

function MacroChart({ days, proteinTargetG }: { days: NDay[]; proteinTargetG: number | null }) {
  const rows = days.filter((d) => d.protein != null || d.carbs != null || d.fat != null).slice(-14);
  const data = React.useMemo(() => ({
    labels: rows.map((d) => fmtD(d.date)),
    datasets: [
      { label: "Protein", data: rows.map((d) => d.protein ?? 0), backgroundColor: P_COLOR, stack: "m", borderRadius: 3 },
      { label: "Carbs", data: rows.map((d) => d.carbs ?? 0), backgroundColor: C_COLOR, stack: "m", borderRadius: 3 },
      { label: "Fett", data: rows.map((d) => d.fat ?? 0), backgroundColor: F_COLOR, stack: "m", borderRadius: 3 },
    ],
  }), [rows]);
  const options = React.useMemo(() => ({
    ...PERF_BASE_OPTIONS,
    scales: {
      x: { ...PERF_BASE_OPTIONS.scales.x, stacked: true },
      y: { ...PERF_BASE_OPTIONS.scales.y, stacked: true, ticks: { callback: (v: number | string) => `${v} g` } },
    },
    plugins: {
      ...PERF_BASE_OPTIONS.plugins,
      tooltip: {
        ...PERF_BASE_OPTIONS.plugins.tooltip,
        callbacks: { label: (i: { dataset: { label?: string }; raw: unknown }) => `${i.dataset.label}: ${Math.round(Number(i.raw))} g` },
      },
    },
  }), []);
  const today = rows[rows.length - 1];
  return (
    <div className="space-y-2">
      <div className="h-56"><Chart type="bar" data={data} options={options} /></div>
      {today && (
        <p className="text-[11px] text-muted-foreground">
          Letzter Eintrag ({format(parseISO(today.date), "d. MMM", { locale: de })}): <span className="text-emerald-700 font-medium">P {Math.round(today.protein ?? 0)} g</span> ·
          <span className="text-amber-700 font-medium"> C {Math.round(today.carbs ?? 0)} g</span> ·
          <span className="text-violet-700 font-medium"> F {Math.round(today.fat ?? 0)} g</span>
          {proteinTargetG ? <> — Protein-Ziel ~{proteinTargetG} g {(today.protein ?? 0) >= proteinTargetG ? "✓" : `(${Math.round(proteinTargetG - (today.protein ?? 0))} g fehlen)`}</> : null}
        </p>
      )}
    </div>
  );
}

function CaloriesChart({ days }: { days: NDay[] }) {
  const rows = days.slice(-14);
  const data = React.useMemo(() => ({
    labels: rows.map((d) => fmtD(d.date)),
    datasets: [
      { label: "Zufuhr", data: rows.map((d) => d.caloriesIn), backgroundColor: IN_COLOR, borderRadius: 3 },
      { label: "Verbrauch", data: rows.map((d) => d.caloriesOut), backgroundColor: OUT_COLOR, borderRadius: 3 },
    ],
  }), [rows]);
  const options = React.useMemo(() => ({
    ...PERF_BASE_OPTIONS,
    scales: { x: PERF_BASE_OPTIONS.scales.x, y: { ...PERF_BASE_OPTIONS.scales.y, ticks: { callback: (v: number | string) => `${v}` } } },
    plugins: {
      ...PERF_BASE_OPTIONS.plugins,
      tooltip: {
        ...PERF_BASE_OPTIONS.plugins.tooltip,
        callbacks: { label: (i: { dataset: { label?: string }; raw: unknown }) => `${i.dataset.label}: ${i.raw == null ? "—" : Math.round(Number(i.raw)) + " kcal"}` },
      },
    },
  }), []);
  return <div className="h-56"><Chart type="bar" data={data} options={options} /></div>;
}

function WeightChart({ days }: { days: NDay[] }) {
  const rows = days.filter((d) => d.weightKg != null);
  if (rows.length < 2) return null;
  const data = {
    labels: rows.map((d) => fmtD(d.date)),
    datasets: [{ label: "Gewicht", data: rows.map((d) => d.weightKg), borderColor: W_COLOR, backgroundColor: "transparent", borderWidth: 2, pointRadius: 2, tension: 0.25 }],
  };
  const options = {
    ...PERF_BASE_OPTIONS,
    plugins: { ...PERF_BASE_OPTIONS.plugins, legend: { display: false },
      tooltip: { ...PERF_BASE_OPTIONS.plugins.tooltip, callbacks: { label: (i: { raw: unknown }) => `${i.raw} kg` } } },
  };
  return <div className="h-40"><Chart type="line" data={data} options={options} /></div>;
}

export default function NutritionPage() {
  const q = useQuery<NResp>({
    queryKey: ["nutrition-full", 60],
    queryFn: async () => {
      const res = await fetch("/api/health/nutrition?days=60");
      if (!res.ok) throw new Error("nutrition");
      return res.json();
    },
    staleTime: 5 * 60_000,
  });

  const data = q.data;
  const days = data?.days ?? [];
  const withBoth = days.filter((d) => d.caloriesIn != null && d.caloriesOut != null);
  const latest = days.filter((d) => d.caloriesIn != null).slice(-1)[0] ?? null;
  // Letzter Eintrag aelter als gestern -> nicht als "aktuell" anzeigen
  const age = latest ? entryAge(latest.date) : null;
  const lastLabel = latest ? format(parseISO(latest.date), "d. MMM", { locale: de }) : "";
  const rangeNote = age?.stale ? ` · bis ${lastLabel}` : "";
  const hasData = days.length > 0;
  const rec = data?.recommendation;
  const f = data?.forecast;

  return (
    <div className="space-y-5 pb-24 sm:pb-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Utensils className="h-5 w-5 text-primary" /> Ernährung
        </h1>
        <p className="text-sm text-muted-foreground mt-1">Zufuhr (MyFitnessPal), Verbrauch (Garmin) & Gewicht — mit Defizit-Analyse.</p>
      </div>

      {/* Ziel je Tag nach Trainingsplan (auch ohne aktuelle MFP-Eintraege nuetzlich) */}
      {/* Ganz oben: heute gegessen vs. offen + Makros vs. Ziel */}
      <TodayNutritionCharts />

      <NutritionPlanCard />

      {q.isLoading && <div className="flex justify-center py-16 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>}

      {!q.isLoading && !hasData && (
        <p className="text-sm text-muted-foreground">Noch keine MyFitnessPal-Daten synchronisiert.</p>
      )}

      {hasData && data && (
        <>
          {/* KPIs letzter Tag */}
          {latest && age?.stale && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="col-span-2 sm:col-span-3 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2.5">
                <p className="text-sm font-semibold">Heute nicht getrackt</p>
                <p className="text-xs text-muted-foreground">
                  Letzter Eintrag in MyFitnessPal: {lastLabel} ({age.label}), {kcal(latest.caloriesIn)} kcal. Die Diagramme unten zeigen nur getrackte Tage.
                </p>
              </div>
              <Kpi label="Gewicht" value={data.latestWeightKg ? `${data.latestWeightKg.toFixed(1)} kg` : "—"} />
            </div>
          )}
          {latest && !age?.stale && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Kpi label={`Zufuhr (${age?.label ?? ""})`} value={`${kcal(latest.caloriesIn)} kcal`} sub={lastLabel} />
              <Kpi label="Verbrauch" value={latest.caloriesOut != null ? `${kcal(latest.caloriesOut)} kcal` : "—"} />
              <Kpi label="Bilanz" value={latest.balance != null ? `${latest.balance >= 0 ? "+" : ""}${kcal(latest.balance)}` : "—"}
                tone={latest.balance == null ? "muted" : latest.balance < -100 ? "good" : latest.balance > 150 ? "warn" : "muted"}
                sub={latest.balance != null ? (latest.balance < 0 ? "Defizit" : "Überschuss") : undefined} />
              <Kpi label="Gewicht" value={data.latestWeightKg ? `${data.latestWeightKg.toFixed(1)} kg` : "—"} />
            </div>
          )}

          {/* Empfehlung */}
          {rec && (
            <Card className={cn("border",
              rec.direction === "more" ? "border-emerald-500/40 bg-emerald-500/5"
              : rec.direction === "less" ? "border-amber-500/40 bg-amber-500/5"
              : "border-border")}>
              <CardContent className="py-4 flex items-start gap-3">
                {rec.direction === "more" ? <TrendingUp className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
                  : rec.direction === "less" ? <TrendingDown className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                  : <Minus className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />}
                <div className="space-y-1">
                  <p className="text-sm font-semibold">{rec.headline}
                    {rec.suggestedDeltaKcal !== 0 && (
                      <span className={cn("ml-2 text-xs rounded-full px-2 py-0.5 border",
                        rec.suggestedDeltaKcal > 0 ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-800" : "bg-amber-500/15 border-amber-500/40 text-amber-800")}>
                        {rec.suggestedDeltaKcal > 0 ? "+" : ""}{rec.suggestedDeltaKcal} kcal/Tag
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">{rec.detail}</p>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Verbrauchsprognose */}
          {f && (f.avgTdee != null || f.avgIntake != null) && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Flame className="h-4 w-4 text-primary" /> Verbrauchsprognose (Ø 7 Tage)</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <Kpi label="Ø Tagesumsatz" value={`${kcal(f.avgTdee)} kcal`} sub="Erhaltung" />
                  <Kpi label="Ø Zufuhr" value={`${kcal(f.avgIntake)} kcal`} />
                  <Kpi label="Ø Bilanz" value={f.avgBalance != null ? `${f.avgBalance >= 0 ? "+" : ""}${kcal(f.avgBalance)}` : "—"}
                    tone={f.avgBalance == null ? "muted" : f.avgBalance < 0 ? "good" : "warn"} />
                </div>
                {f.avgTdee != null && (
                  <p className="text-[11px] text-muted-foreground">
                    Richtwerte auf Basis deines Umsatzes: <span className="text-foreground">Erhaltung ~{kcal(f.avgTdee)} kcal</span> ·
                    Aufbau (~+0,25 kg/Wo) ~<span className="text-emerald-700">{kcal(f.avgTdee + 300)}</span> ·
                    Defizit (~-0,5 kg/Wo) ~<span className="text-amber-700">{kcal(f.avgTdee - 550)}</span>.
                    <br />Verbrauch = Garmin-Tagesumsatz (BMR + Aktivität). Genauer, je konstanter du Garmin trägst.
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {/* Makro-Säulen */}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Makro-Verteilung (letzte 14 getrackte Tage{rangeNote})</CardTitle></CardHeader>
            <CardContent><MacroChart days={days} proteinTargetG={data.proteinTargetG} /></CardContent>
          </Card>

          {/* Kalorien letzte Tage */}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Kalorien: Zufuhr vs. Verbrauch (letzte 14 getrackte Tage{rangeNote})</CardTitle></CardHeader>
            <CardContent>
              {withBoth.length >= 2 ? <CaloriesChart days={days} /> : <p className="py-10 text-center text-sm text-muted-foreground">Noch zu wenige Tage mit Zufuhr UND Verbrauch.</p>}
            </CardContent>
          </Card>

          {/* Gewichtstrend */}
          {days.filter((d) => d.weightKg != null).length >= 2 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Scale className="h-4 w-4 text-primary" /> Gewichtstrend</CardTitle></CardHeader>
              <CardContent><WeightChart days={days} /></CardContent>
            </Card>
          )}

          {/* Wochen-Rückblick */}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Wochen-Rückblick</CardTitle></CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border/60">
                      <th className="px-4 py-2 font-medium">Woche</th>
                      <th className="px-4 py-2 font-medium">Ø Zufuhr</th>
                      <th className="px-4 py-2 font-medium">Ø Verbrauch</th>
                      <th className="px-4 py-2 font-medium">Ø Bilanz/Tag</th>
                      <th className="px-4 py-2 font-medium hidden sm:table-cell">Gewicht Δ</th>
                      <th className="px-4 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {(data.weeks ?? []).map((w) => (
                      <tr key={w.weekStart} className="border-b border-border/30 last:border-0">
                        <td className="px-4 py-2 whitespace-nowrap">{format(parseISO(w.weekStart), "d.M.", { locale: de })}–{format(parseISO(w.weekEnd), "d.M.", { locale: de })}<span className="text-[10px] text-muted-foreground ml-1">({w.daysLogged}d)</span></td>
                        <td className="px-4 py-2">{kcal(w.intakeAvg)}</td>
                        <td className="px-4 py-2">{kcal(w.outAvg)}</td>
                        <td className={cn("px-4 py-2", w.balanceAvgPerDay == null ? "" : w.balanceAvgPerDay < 0 ? "text-emerald-700" : "text-amber-700")}>
                          {w.balanceAvgPerDay == null ? "—" : `${w.balanceAvgPerDay >= 0 ? "+" : ""}${kcal(w.balanceAvgPerDay)}`}
                        </td>
                        <td className="px-4 py-2 hidden sm:table-cell">{w.weightChange == null ? "—" : `${w.weightChange >= 0 ? "+" : ""}${w.weightChange} kg`}</td>
                        <td className="px-4 py-2">
                          {w.inDeficit == null ? <span className="text-muted-foreground text-xs">—</span>
                            : w.inDeficit ? <span className="text-[11px] rounded-full px-2 py-0.5 bg-emerald-500/15 border border-emerald-500/40 text-emerald-800">Defizit</span>
                            : <span className="text-[11px] rounded-full px-2 py-0.5 bg-amber-500/15 border border-amber-500/40 text-amber-800">Überschuss</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="px-4 py-2 text-[11px] text-muted-foreground">
                Bilanz negativ = Defizit (abnehmend). „Gewicht Δ" ist die reale Veränderung — der Abgleich mit dem bilanzierten Defizit zeigt, ob deine kcal-Schätzung stimmt.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
