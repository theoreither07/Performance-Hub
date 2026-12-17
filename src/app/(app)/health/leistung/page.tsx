"use client";

/**
 * Leistungsstatistiken im Stil von intervals.icu:
 * KPI-Zeile (Fitness/Ermuedung/Form/Ramp/Wochen-Load) ueber dem
 * Fitness-Form-Chart, Wochen-Load, HF-Zonen und Metrik-Trends.
 */
import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";
import { FitnessFormChart } from "@/components/health/performance/fitness-form-chart";
import { WeeklyLoadChart } from "@/components/health/performance/weekly-load-chart";
import { ZonesChart } from "@/components/health/performance/zones-chart";
import { MetricTrendCard } from "@/components/health/performance/metric-trend-card";
import { HealthTrends } from "@/components/health/health-trends";
import { HealthTabsBar } from "@/components/health/health-tabs";
import type { PerformanceStats } from "@/lib/health/performance-stats";

const RANGES = [
  { days: 42, label: "6 W" },
  { days: 90, label: "3 M" },
  { days: 180, label: "6 M" },
  { days: 365, label: "1 J" },
] as const;

const FORM_ZONE_LABEL: Record<PerformanceStats["current"]["formZone"], { label: string; hint: string }> = {
  transition: { label: "Transition", hint: "Sehr frisch — Detraining-Risiko, Belastung hochfahren" },
  fresh: { label: "Frisch", hint: "Form-Peak — bereit für harte Einheiten oder Wettkampf" },
  grey: { label: "Neutral", hint: "Solider Aufbau-Zustand" },
  optimal: { label: "Optimal", hint: "Produktives Training — Belastung wird gut absorbiert" },
  highRisk: { label: "Hohes Risiko", hint: "Überlastung — Erholung priorisieren" },
};

function Kpi({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn("font-data mt-1 text-xl font-semibold", accent)}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{sub}</p>}
    </div>
  );
}

export default function LeistungPage() {
  const [days, setDays] = React.useState<number>(90);

  const { data, isLoading } = useQuery<PerformanceStats>({
    queryKey: ["health-performance", days],
    queryFn: async () => {
      const res = await fetch(`/api/health/performance?days=${days}`);
      if (!res.ok) throw new Error("Leistungsdaten konnten nicht geladen werden");
      return res.json();
    },
  });

  const zone = data ? FORM_ZONE_LABEL[data.current.formZone] : null;
  const hasZones = data?.weeks.some((w) => Object.values(w.zones).some((v) => v > 0)) ?? false;

  return (
    <div className="space-y-6 pb-8">
      <div className="space-y-5">
        <div>
          <Link
            href="/health"
            className="mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3 w-3" /> Health
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Leistung</h1>
        </div>
        <HealthTabsBar active="leistung" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Belastung &amp; Form</p>
        <div className="flex items-center rounded-lg border border-border p-0.5" role="tablist" aria-label="Zeitraum">
          {RANGES.map((r) => (
            <button
              key={r.days}
              type="button"
              role="tab"
              aria-selected={days === r.days}
              onClick={() => setDays(r.days)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                days === r.days ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading || !data ? (
        <div className="flex items-center justify-center py-24 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Kpi label="Fitness · CTL" value={data.current.ctl.toFixed(0)} sub="42-Tage-Belastung" />
            <Kpi label="Ermüdung · ATL" value={data.current.atl.toFixed(0)} sub="7-Tage-Belastung" />
            <Kpi
              label="Form · TSB"
              value={`${data.current.tsb > 0 ? "+" : ""}${data.current.tsb.toFixed(0)}`}
              sub={zone ? `${zone.label} — ${zone.hint}` : undefined}
            />
            <Kpi
              label="Ramp Rate"
              value={`${data.current.rampRate > 0 ? "+" : ""}${data.current.rampRate.toFixed(1)}`}
              sub="CTL-Änderung / Woche"
            />
            <Kpi label="Load diese Woche" value={data.current.weekLoad.toFixed(0)} sub="seit Montag" />
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Fitness, Ermüdung & Form</CardTitle>
            </CardHeader>
            <CardContent>
              <FitnessFormChart days={data.days} />
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Load pro Woche</CardTitle>
              </CardHeader>
              <CardContent>
                <WeeklyLoadChart weeks={data.weeks} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Zeit in HF-Zonen</CardTitle>
              </CardHeader>
              <CardContent>
                {hasZones ? (
                  <ZonesChart weeks={data.weeks} />
                ) : (
                  <p className="py-16 text-center text-sm text-muted-foreground">
                    Keine Zonen-Daten im Zeitraum — kommen mit dem nächsten Garmin-Sync.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <MetricTrendCard title="VO2max" unit="ml/kg/min" points={data.vo2max} />
            <MetricTrendCard title="Ruhepuls" unit="bpm" points={data.restingHr} lowerIsBetter decimals={0} />
            <MetricTrendCard title="Gewicht" unit="kg" points={data.weight} lowerIsBetter />
          </div>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            CTL = exponentiell gewichtete 42-Tage-Belastung („Fitness“), ATL = 7-Tage („Ermüdung“),
            TSB = CTL − ATL („Form“). Load aus Garmin Training Load, bei manuellen Einheiten geschätzt
            aus Dauer × RPE. Monotonie &amp; Strain nach Foster.
          </p>
        </>
      )}

      {/* Frueher eigener Tab "Trends" auf /health (am Handy nicht erreichbar) */}
      <section id="trends" className="scroll-mt-20 space-y-4 border-t border-border pt-6">
        <h2 className="text-lg font-semibold tracking-tight">Trends</h2>
        <HealthTrends />
      </section>
    </div>
  );
}
