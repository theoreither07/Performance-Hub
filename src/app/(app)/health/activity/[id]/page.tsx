"use client";

/**
 * Aktivitaets-Detailseite — Garmin-Connect-artige Gesamtansicht eines Trainings:
 * Kennzahlen, Route (GPS-Spur), HF-Zonen, Runden/Splits und HF-/Cadence-Verlauf.
 */
import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Activity, Bike, Dumbbell, Footprints, Mountain, Waves, MapPin } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { format, parseISO } from "date-fns";
import { de } from "@/lib/i18n/date-locale";
import { Chart } from "react-chartjs-2";
import "@/components/charts/chartjs-setup";
import { PERF_COLORS, PERF_BASE_OPTIONS } from "@/components/charts/chartjs-setup";
import { cn } from "@/lib/utils/cn";

interface Lap { lapIndex?: number; distance?: number; duration?: number; movingDuration?: number; averageHR?: number; maxHR?: number; averageSpeed?: number; averageRunCadence?: number; elevationGain?: number }
interface Detail {
  laps: Lap[] | null;
  hrCurve: { tSec: number; hr: number }[] | null;
  cadenceCurve: { tSec: number; cadence: number }[] | null;
  hrMaxAt: number | null;
  paceDriftPct: number | null;
  cadenceDriftPct: number | null;
  timeInZone: Record<string, number> | null;
  route: [number, number][] | null;
}
interface WorkoutFull {
  id: string; date: string; startTime: string; type: string; name: string | null;
  durationSec: number; distanceM: number | null; calories: number | null;
  avgHr: number | null; maxHr: number | null; avgPower: number | null;
  trainingLoad: number | null; aerobicEffect: number | null; anaerobicEffect: number | null;
  hrZones: Record<string, number> | null; rpe: number | null; feeling: number | null; notes: string | null;
  source: string; detail: Detail | null;
}

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  running: Footprints, cycling: Bike, strength: Dumbbell, yoga: Activity, swimming: Waves, hiking: Mountain, rowing: Activity, boxing: Activity, breathwork: Activity, jump: Activity, other: Activity,
};
const TYPE_LABEL: Record<string, string> = {
  running: "Laufen", cycling: "Radfahren", strength: "Krafttraining", yoga: "Yoga", swimming: "Schwimmen", hiking: "Wandern", rowing: "Rudern", boxing: "Boxen", breathwork: "Atemübung", jump: "Sprungtraining", other: "Sonstiges",
};

const fmtDur = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};
const fmtKm = (m: number | null) => (m && m > 0 ? `${(m / 1000).toFixed(2)} km` : "—");
const fmtPace = (m: number | null, sec: number) => {
  if (!m || m < 50) return null;
  const paceSec = sec / (m / 1000);
  return `${Math.floor(paceSec / 60)}:${String(Math.round(paceSec % 60)).padStart(2, "0")} /km`;
};
const fmtSpeed = (m: number | null, sec: number) => (m && sec ? `${(m / 1000 / (sec / 3600)).toFixed(1)} km/h` : null);
const paceFromSpeed = (mps: number | undefined) => {
  if (!mps || mps < 0.3) return "—";
  const paceSec = 1000 / mps;
  return `${Math.floor(paceSec / 60)}:${String(Math.round(paceSec % 60)).padStart(2, "0")}`;
};

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="font-data mt-1 text-lg font-semibold tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

function RouteMap({ pts }: { pts: [number, number][] }) {
  const W = 640, H = 300, pad = 16;
  const lats = pts.map((p) => p[0]), lngs = pts.map((p) => p[1]);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const latMid = (minLat + maxLat) / 2;
  const kx = Math.cos((latMid * Math.PI) / 180);
  const spanX = Math.max(1e-6, (maxLng - minLng) * kx), spanY = Math.max(1e-6, maxLat - minLat);
  const scale = Math.min((W - 2 * pad) / spanX, (H - 2 * pad) / spanY);
  const offX = (W - spanX * scale) / 2, offY = (H - spanY * scale) / 2;
  const project = (lat: number, lng: number): [number, number] => [
    offX + (lng - minLng) * kx * scale,
    offY + (maxLat - lat) * scale,
  ];
  const d = pts.map((p, i) => { const [x, y] = project(p[0], p[1]); return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`; }).join(" ");
  const [sx, sy] = project(pts[0][0], pts[0][1]);
  const [ex, ey] = project(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto rounded-lg bg-muted/20" role="img" aria-label="GPS-Route">
      <path d={d} fill="none" stroke={PERF_COLORS.ctl} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={sx} cy={sy} r={5} fill="#3ecf8e" stroke="#0b0b0d" strokeWidth={1.5} />
      <circle cx={ex} cy={ey} r={5} fill="#e66767" stroke="#0b0b0d" strokeWidth={1.5} />
    </svg>
  );
}

function HrZones({ zones }: { zones: Record<string, number> }) {
  const entries = Object.entries(zones)
    .filter(([, v]) => typeof v === "number" && v > 0)
    .sort((a, b) => a[0].localeCompare(b[0]));
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (total === 0) return null;
  const colors = ["#4a90d9", "#3ecf8e", "#e0b93a", "#e08a3a", "#e66767"];
  return (
    <div className="space-y-2">
      {entries.map(([z, sec], i) => {
        const pct = (sec / total) * 100;
        return (
          <div key={z} className="flex items-center gap-2">
            <span className="w-14 text-xs text-muted-foreground shrink-0">Zone {z.replace(/\D/g, "") || i + 1}</span>
            <div className="flex-1 h-5 rounded bg-muted/40 overflow-hidden">
              <div className="h-full rounded" style={{ width: `${pct}%`, backgroundColor: colors[Math.min(i, colors.length - 1)] }} />
            </div>
            <span className="w-20 text-right text-xs tabular-nums shrink-0">{fmtDur(sec)} · {Math.round(pct)}%</span>
          </div>
        );
      })}
    </div>
  );
}

function CurveChart({ curve, label, color, unit }: { curve: { tSec: number; v: number }[]; label: string; color: string; unit: string }) {
  const data = React.useMemo(() => ({
    labels: curve.map((p) => `${Math.floor(p.tSec / 60)}m`),
    datasets: [{ label, data: curve.map((p) => p.v), borderColor: color, backgroundColor: "transparent", borderWidth: 2, pointRadius: 0, tension: 0.3 }],
  }), [curve, label, color]);
  const options = React.useMemo(() => ({
    ...PERF_BASE_OPTIONS,
    plugins: { ...PERF_BASE_OPTIONS.plugins, legend: { display: false },
      tooltip: { ...PERF_BASE_OPTIONS.plugins.tooltip, callbacks: { label: (i: { raw: unknown }) => `${i.raw} ${unit}` } } },
  }), [unit]);
  return <div className="h-40"><Chart type="line" data={data} options={options} /></div>;
}

export default function ActivityDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: w, isLoading, isError } = useQuery<WorkoutFull>({
    queryKey: ["workout-detail", id],
    queryFn: async () => {
      const res = await fetch(`/api/workouts/${id}`);
      if (!res.ok) throw new Error("nicht gefunden");
      return res.json();
    },
  });

  if (isLoading) return <div className="flex justify-center py-24 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  if (isError || !w) return (
    <div className="space-y-4">
      <Link href="/health" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3 w-3" /> Health</Link>
      <p className="text-sm text-muted-foreground">Training nicht gefunden.</p>
    </div>
  );

  const Icon = ICONS[w.type] ?? Activity;
  const isRun = w.type === "running" || w.type === "hiking";
  const laps = (w.detail?.laps ?? []) as Lap[];
  const hrCurve = (w.detail?.hrCurve ?? []).map((p) => ({ tSec: p.tSec, v: p.hr }));
  const cadCurve = (w.detail?.cadenceCurve ?? []).map((p) => ({ tSec: p.tSec, v: p.cadence }));
  const route = w.detail?.route ?? null;
  const zones = w.hrZones ?? null;

  return (
    <div className="space-y-5 pb-24 sm:pb-8">
      <div>
        <Link href="/health" className="mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3 w-3" /> Health
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <span className="h-9 w-9 rounded-full bg-primary/15 flex items-center justify-center"><Icon className="h-5 w-5 text-primary" /></span>
          {w.name ?? TYPE_LABEL[w.type] ?? w.type}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          {format(parseISO(w.startTime), "EEEE, d. MMMM yyyy · HH:mm", { locale: de })} Uhr
          {w.source === "manual" ? " · manuell erfasst" : ""}
        </p>
      </div>

      {/* Kennzahlen */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Dauer" value={fmtDur(w.durationSec)} />
        {w.distanceM ? <Kpi label="Distanz" value={fmtKm(w.distanceM)} /> : null}
        {isRun
          ? (fmtPace(w.distanceM, w.durationSec) ? <Kpi label="Ø Pace" value={fmtPace(w.distanceM, w.durationSec)!} /> : null)
          : (fmtSpeed(w.distanceM, w.durationSec) ? <Kpi label="Ø Tempo" value={fmtSpeed(w.distanceM, w.durationSec)!} /> : null)}
        {w.avgHr ? <Kpi label="Ø Herzfrequenz" value={`${Math.round(w.avgHr)} bpm`} sub={w.maxHr ? `max ${Math.round(w.maxHr)} bpm` : undefined} /> : null}
        {w.calories ? <Kpi label="Kalorien" value={`${Math.round(w.calories)} kcal`} /> : null}
        {w.avgPower ? <Kpi label="Ø Leistung" value={`${Math.round(w.avgPower)} W`} /> : null}
        {w.trainingLoad ? <Kpi label="Training Load" value={String(Math.round(w.trainingLoad))} /> : null}
        {w.aerobicEffect ? <Kpi label="Aerober Effekt" value={w.aerobicEffect.toFixed(1)} sub={w.anaerobicEffect ? `anaerob ${w.anaerobicEffect.toFixed(1)}` : undefined} /> : null}
        {w.detail?.paceDriftPct != null ? <Kpi label="Pace-Drift" value={`${w.detail.paceDriftPct > 0 ? "+" : ""}${w.detail.paceDriftPct}%`} sub="1. vs. letztes Viertel" /> : null}
      </div>

      {/* Route */}
      {route && route.length > 1 && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><MapPin className="h-4 w-4 text-primary" /> Route</CardTitle></CardHeader>
          <CardContent><RouteMap pts={route} /></CardContent>
        </Card>
      )}

      {/* HF-Zonen */}
      {zones && Object.keys(zones).length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Zeit in Herzfrequenz-Zonen</CardTitle></CardHeader>
          <CardContent><HrZones zones={zones} /></CardContent>
        </Card>
      )}

      {/* Verlauf */}
      {(hrCurve.length > 1 || cadCurve.length > 1) && (
        <div className="grid gap-5 lg:grid-cols-2">
          {hrCurve.length > 1 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Herzfrequenz-Verlauf</CardTitle></CardHeader>
              <CardContent><CurveChart curve={hrCurve} label="HF" color={PERF_COLORS.atl} unit="bpm" /></CardContent>
            </Card>
          )}
          {cadCurve.length > 1 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Cadence-Verlauf</CardTitle></CardHeader>
              <CardContent><CurveChart curve={cadCurve} label="Cadence" color={PERF_COLORS.tsb} unit="spm" /></CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Runden / Splits */}
      {laps.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Runden / Splits</CardTitle></CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border/60">
                    <th className="px-4 py-2 font-medium">#</th>
                    <th className="px-4 py-2 font-medium">Distanz</th>
                    <th className="px-4 py-2 font-medium">Zeit</th>
                    <th className="px-4 py-2 font-medium">{isRun ? "Pace" : "Tempo"}</th>
                    <th className="px-4 py-2 font-medium">Ø HF</th>
                    <th className="px-4 py-2 font-medium hidden sm:table-cell">Cadence</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {laps.map((l, i) => (
                    <tr key={i} className="border-b border-border/30 last:border-0">
                      <td className="px-4 py-2 text-muted-foreground">{l.lapIndex ?? i + 1}</td>
                      <td className="px-4 py-2">{l.distance ? `${(l.distance / 1000).toFixed(2)} km` : "—"}</td>
                      <td className="px-4 py-2">{l.duration ? fmtDur(l.duration) : "—"}</td>
                      <td className="px-4 py-2">
                        {isRun
                          ? (l.averageSpeed ? `${paceFromSpeed(l.averageSpeed)} /km` : "—")
                          : (l.averageSpeed ? `${(l.averageSpeed * 3.6).toFixed(1)} km/h` : "—")}
                      </td>
                      <td className="px-4 py-2">{l.averageHR ? `${Math.round(l.averageHR)}` : "—"}</td>
                      <td className="px-4 py-2 hidden sm:table-cell">{l.averageRunCadence ? Math.round(l.averageRunCadence) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Subjektiv */}
      {(w.rpe != null || w.feeling != null || (w.notes && w.notes.trim())) && (
        <Card>
          <CardHeader><CardTitle className="text-base">Eigene Bewertung</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex flex-wrap gap-4">
              {w.rpe != null && <span>RPE: <span className="font-semibold">{w.rpe}/10</span></span>}
              {w.feeling != null && <span>Gefühl: <span className="font-semibold">{w.feeling}/10</span></span>}
            </div>
            {w.notes && w.notes.trim() && <p className="text-muted-foreground whitespace-pre-wrap">{w.notes}</p>}
          </CardContent>
        </Card>
      )}

      {!route && !zones && laps.length === 0 && hrCurve.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Für dieses Training liegen noch keine Detaildaten vor (Route/Runden/Verlauf werden beim nächsten Garmin-Sync nachgeladen).
        </p>
      )}
    </div>
  );
}
