"use client";

/**
 * Cycling-Profile Card — das Rad-Pendant zur Pace-Predictor-Card.
 *
 * FTP-Schätzung aus den letzten 90 Tagen Rad-Workouts mit Power-Daten:
 * bestes gewichtetes avgPower-Ergebnis (20-30min × 0.95 — klassische
 * 95%-of-20min-Regel; 30-70min × 1.0 — ~1h-Effort entspricht FTP;
 * >70min × 1.03 — lange Fahrten unterschaetzen). Daraus die ueblichen
 * Coggan-Zonen + Intervallziele (Sweet Spot 88-94%, Threshold 95-105%,
 * VO2max 106-120%).
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Bike } from "lucide-react";

interface Workout {
  date: string;
  type: string;
  durationSec: number;
  avgPower: number | null;
}
interface WorkoutsResponse { workouts: Workout[] }

const isRide = (t: string) => /cycl|bike|ride|rad/i.test(t);

function estimateFtp(rides: Workout[]): { ftp: number; basis: Workout; factor: number } | null {
  let best: { ftp: number; basis: Workout; factor: number } | null = null;
  for (const w of rides) {
    if (!w.avgPower || w.avgPower < 60) continue;
    const min = w.durationSec / 60;
    if (min < 20) continue; // zu kurz fuer FTP-Aussage
    const factor = min < 30 ? 0.95 : min <= 70 ? 1.0 : 1.03;
    const ftp = w.avgPower * factor;
    if (!best || ftp > best.ftp) best = { ftp, basis: w, factor };
  }
  return best;
}

const ZONES: { label: string; name: string; lo: number; hi: number | null }[] = [
  { label: "Z1", name: "Recovery", lo: 0, hi: 0.55 },
  { label: "Z2", name: "Endurance", lo: 0.56, hi: 0.75 },
  { label: "Z3", name: "Tempo", lo: 0.76, hi: 0.9 },
  { label: "Z4", name: "Threshold", lo: 0.91, hi: 1.05 },
  { label: "Z5", name: "VO2max", lo: 1.06, hi: 1.2 },
  { label: "Z6", name: "Anaerob", lo: 1.21, hi: 1.5 },
];

export function CyclingProfileCard() {
  const workoutsQ = useQuery<WorkoutsResponse>({
    queryKey: ["workouts-cycling", 90],
    queryFn: async () => {
      const res = await fetch("/api/workouts?days=90");
      if (!res.ok) throw new Error("w");
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  // Gewicht kommt aus BodyWeightEntry (manuell getrackt) — HealthMetric hat keinen weight-Kind.
  const weightQ = useQuery<{ entries: { date: string; weightKg: number }[] }>({
    queryKey: ["body-weight"],
    queryFn: async () => {
      const res = await fetch("/api/health/weight");
      if (!res.ok) throw new Error("w");
      return res.json();
    },
    staleTime: 10 * 60_000,
  });

  const rides = (workoutsQ.data?.workouts ?? []).filter((w) => isRide(w.type));
  const ridesWithPower = rides.filter((w) => w.avgPower !== null);
  const est = estimateFtp(rides);
  const ftp = est ? Math.round(est.ftp) : null;

  const weightEntries = weightQ.data?.entries ?? [];
  const weightKg = weightEntries.length ? weightEntries[weightEntries.length - 1].weightKg : null;
  const wkg = ftp !== null && weightKg ? ftp / weightKg : null;

  const pct = (p: number) => (ftp !== null ? Math.round(ftp * p) : null);

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 font-semibold">
            <Bike className="h-3.5 w-3.5 text-primary" /> Rad-Profil
          </p>
          <span className="text-[10px] text-muted-foreground">Letzte 90d · {rides.length} Fahrten</span>
        </div>

        {ftp === null ? (
          <p className="text-xs text-muted-foreground py-4">
            Noch keine Fahrt ≥ 20 min mit Power-Daten in 90 Tagen — FTP-Schätzung braucht
            mindestens einen härteren Effort mit Powermeter/Smart-Trainer
            ({ridesWithPower.length} Fahrten mit Power gefunden).
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="rounded-lg bg-muted/30 p-3 space-y-0.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">FTP (geschätzt)</p>
                <p className="text-base font-bold tabular-nums">{ftp} W</p>
                <p className="text-[10px] text-muted-foreground">
                  Basis {est!.basis.date.slice(8, 10)}.{est!.basis.date.slice(5, 7)}. · {Math.round(est!.basis.durationSec / 60)} min
                </p>
              </div>
              <div className="rounded-lg bg-muted/30 p-3 space-y-0.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">W/kg</p>
                <p className="text-base font-bold tabular-nums">{wkg !== null ? wkg.toFixed(2) : "—"}</p>
                <p className="text-[10px] text-muted-foreground">{weightKg ? `bei ${weightKg.toFixed(1)} kg` : "kein Gewicht"}</p>
              </div>
              <div className="rounded-lg bg-muted/30 p-3 space-y-0.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Sweet Spot</p>
                <p className="text-base font-bold tabular-nums">{pct(0.88)}–{pct(0.94)} W</p>
                <p className="text-[10px] text-muted-foreground">2-3 × 10-20 min</p>
              </div>
              <div className="rounded-lg bg-muted/30 p-3 space-y-0.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">VO2max-Power</p>
                <p className="text-base font-bold tabular-nums">{pct(1.06)}–{pct(1.2)} W</p>
                <p className="text-[10px] text-muted-foreground">4-6 × 3-5 min</p>
              </div>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {ZONES.map((z) => (
                <div key={z.label} className="rounded-md bg-muted/20 px-2 py-1.5">
                  <p className="text-[10px] font-semibold">{z.label} <span className="font-normal text-muted-foreground">{z.name}</span></p>
                  <p className="text-[11px] tabular-nums text-muted-foreground">
                    {z.hi === null ? `> ${pct(z.lo)} W` : `${pct(z.lo)}–${pct(z.hi)} W`}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
