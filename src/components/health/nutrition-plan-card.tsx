"use client";

/**
 * Ernaehrungsziel je Tag nach Trainingsplan + Zufuhr + Rueckblick-Statistik.
 * Daten: /api/health/nutrition-plan (berechnet aus eigenen Garmin-/Workout-/MFP-Daten).
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { Target } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";
import type { NutritionPlan } from "@/lib/nutrition/plan";

const fmt = (n: number | null | undefined) => (n == null ? "—" : Math.round(n).toLocaleString("de-AT"));

export function useNutritionPlan(weekStart: string) {
  return useQuery<NutritionPlan>({
    queryKey: ["nutrition-plan", weekStart],
    queryFn: async () => {
      const res = await fetch(`/api/health/nutrition-plan?weekStart=${weekStart}`);
      if (!res.ok) throw new Error("nutrition-plan");
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
}

export function NutritionPlanCard() {
  const thisMonday = format(startOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd");
  const nextMonday = format(addDays(parseISO(thisMonday), 7), "yyyy-MM-dd");
  const [week, setWeek] = React.useState(thisMonday);
  const q = useNutritionPlan(week);
  const todayKey = format(new Date(), "yyyy-MM-dd");
  const p = q.data;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Target className="h-4 w-4 text-primary" /> Essen nach Trainingsplan
          </CardTitle>
          <div className="flex gap-1 text-xs">
            {[{ k: thisMonday, l: "Diese Woche" }, { k: nextMonday, l: "Nächste" }].map((w) => (
              <button
                key={w.k}
                type="button"
                onClick={() => setWeek(w.k)}
                className={cn("rounded-md border px-2 py-1", week === w.k ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:text-foreground")}
              >
                {w.l}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isLoading && <p className="text-sm text-muted-foreground">Berechne…</p>}
        {p && !p.available && <p className="text-sm text-muted-foreground">{p.reason}</p>}
        {p && p.available && (
          <>
            <div className="overflow-x-auto -mx-2">
              <table className="w-full text-xs tabular-nums">
                <thead className="text-muted-foreground">
                  <tr className="text-left">
                    <th className="px-2 py-1 font-medium">Tag</th>
                    <th className="px-2 py-1 font-medium">Training</th>
                    <th className="px-2 py-1 font-medium text-right">Ziel kcal</th>
                    <th className="px-2 py-1 font-medium text-right">P / KH / F (g)</th>
                    <th className="px-2 py-1 font-medium text-right">Gegessen</th>
                  </tr>
                </thead>
                <tbody>
                  {p.days.map((d) => (
                    <tr key={d.date} className={cn("border-t border-border/50", d.date === todayKey && "bg-primary/5 font-medium")}>
                      <td className="px-2 py-1.5 whitespace-nowrap">{d.dow} {format(parseISO(d.date), "d.M.")}</td>
                      <td className="px-2 py-1.5 text-muted-foreground">
                        {d.sessions.length ? d.sessions.map((s) => s.title).join(", ") : "Ruhetag"}
                        {d.trainingKcal > 0 && (
                          <span className="block text-[10px]">
                            ~{fmt(d.trainingKcal)} kcal {d.trainingSource === "actual" ? "(laut Garmin)" : "(geschätzt)"}
                            {d.unknownSessions > 0 && ` · ${d.unknownSessions} ohne Schätzung`}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold">{fmt(d.target.kcal)}</td>
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">{d.target.protein} / {d.target.carbs} / {d.target.fat}</td>
                      <td className={cn("px-2 py-1.5 text-right whitespace-nowrap",
                        d.deltaKcal == null ? "text-muted-foreground" : Math.abs(d.deltaKcal) <= d.target.kcal * 0.1 ? "text-emerald-700" : "text-amber-700")}>
                        {d.intake?.kcal != null ? fmt(d.intake.kcal) : "—"}
                        {d.deltaKcal != null && !d.intakeIncomplete && (
                          <span className="block text-[10px]">{d.deltaKcal >= 0 ? "+" : ""}{fmt(d.deltaKcal)}</span>
                        )}
                        {d.intakeIncomplete && <span className="block text-[10px] text-muted-foreground">unvollständig?</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <Stat label="Ziel getroffen (14 T.)" value={p.history.hitRatePct != null ? `${p.history.hitRatePct} %` : "—"} sub={`${p.history.daysComplete} volle Tage getrackt`} />
              <Stat label="Ø Abweichung" value={p.history.avgDeltaKcal != null ? `${p.history.avgDeltaKcal >= 0 ? "+" : ""}${fmt(p.history.avgDeltaKcal)} kcal` : "—"} />
              <Stat label="Ø Protein" value={p.history.avgProteinPerKg != null ? `${p.history.avgProteinPerKg} g/kg` : "—"} sub={`Ziel ${p.settings.proteinPerKg} g/kg`} />
              <Stat label="Prognose" value={p.history.projectedKgPerWeek != null ? `${p.history.projectedKgPerWeek >= 0 ? "+" : ""}${p.history.projectedKgPerWeek} kg/Wo` : "—"} sub="bei deinem Muster" />
            </div>
            {p.history.daysComplete === 0 && (
              <p className="text-[11px] text-muted-foreground">
                Keine vollständig getrackten Tage in den letzten 14 Tagen{p.history.lastLoggedDate ? ` (letzter Eintrag ${format(parseISO(p.history.lastLoggedDate), "d.M.")})` : ""}. Sobald du wieder in MyFitnessPal einträgst, erscheinen Treffer-Quote und Prognose.
              </p>
            )}

            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Berechnet aus deinen Daten: Grundumsatz {fmt(p.baseline.bmr)} kcal (Garmin) + Alltag {fmt(p.baseline.neat)} kcal
              + Training (dein Verbrauch: Laufen {p.rates.kcalPerMin.run ?? "—"}, Rad {p.rates.kcalPerMin.ride ?? "—"}, Kraft {p.rates.kcalPerMin.strength ?? "—"} kcal/min)
              {" "}{p.baseline.surplusKcal >= 0 ? "+" : ""}{p.baseline.surplusKcal} kcal Aufbau-Überschuss. Protein {p.settings.proteinPerKg} g/kg, Fett {p.settings.fatPerKg} g/kg bei {p.baseline.weightKg} kg, Rest Kohlenhydrate.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border border-border/60 px-2 py-1.5">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-[10px] text-muted-foreground">{sub}</p>}
    </div>
  );
}
