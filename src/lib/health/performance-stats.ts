/**
 * Leistungsstatistiken im Stil von intervals.icu.
 *
 * Baut aus WorkoutSession + HealthMetric die Zeitreihen, die die
 * /health/leistung-Seite rendert:
 *  - Fitness/Fatigue/Form: CTL (42d EWMA), ATL (7d EWMA), TSB = CTL - ATL
 *    als TAGES-Serie (score-science.ts berechnet nur den heutigen Punkt).
 *  - Wochen-Aggregate: Load, Dauer, Distanz, Monotonie & Strain (Foster 1998).
 *  - Zeit in HF-Zonen pro Woche (aus WorkoutSession.hrZones).
 *  - Metrik-Trends: VO2max, Ruhepuls, Gewicht.
 *
 * Konventionen wie score-science.ts: λ = exp(-1/τ), Load-Fallback fuer
 * Workouts ohne Garmin-trainingLoad analog live-vitality.estimateTrainingLoad.
 */
import { prisma } from "@/lib/db/prisma";
import { format, subDays, startOfDay } from "date-fns";

export interface DayLoadPoint {
  date: string;   // yyyy-MM-dd
  load: number;   // Summe Tages-Load
  ctl: number;
  atl: number;
  tsb: number;
}

export interface WeekAggregate {
  weekStart: string;      // Montag, yyyy-MM-dd
  load: number;
  durationH: number;
  distanceKm: number;
  sessions: number;
  monotony: number | null; // mean(dailyLoad)/std(dailyLoad) der 7 Tage
  strain: number | null;   // weeklyLoad * monotony
  zones: { z1: number; z2: number; z3: number; z4: number; z5: number }; // Minuten
}

export interface MetricPoint {
  date: string;
  value: number;
}

export interface PerformanceStats {
  days: DayLoadPoint[];
  weeks: WeekAggregate[];
  vo2max: MetricPoint[];
  restingHr: MetricPoint[];
  weight: MetricPoint[];
  current: {
    ctl: number;
    atl: number;
    tsb: number;
    formZone: "transition" | "fresh" | "grey" | "optimal" | "highRisk";
    rampRate: number; // CTL-Aenderung pro Woche (letzte 7 Tage)
    weekLoad: number; // Load der laufenden Woche (Mo-heute)
  };
}

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

/** Fallback-Load fuer Workouts ohne Garmin trainingLoad (manuell erfasste). */
function fallbackLoad(durationSec: number, rpe: number | null, type: string): number {
  const durationMin = durationSec / 60;
  const r = rpe ?? 5;
  const t = type.toLowerCase();
  let factor = 0.1;
  if (t.includes("strength") || t.includes("weight")) factor = 0.08;
  else if (t === "long_cardio" || t.includes("long")) factor = 0.12;
  else if (t.includes("mobility") || t.includes("yoga") || t.includes("stretch")) factor = 0.05;
  return durationMin * r * factor;
}

/** intervals.icu-Konvention fuer die Form-Zonen. */
export function formZone(tsb: number): PerformanceStats["current"]["formZone"] {
  if (tsb > 20) return "transition";
  if (tsb > 5) return "fresh";
  if (tsb > -10) return "grey";
  if (tsb > -30) return "optimal";
  return "highRisk";
}

function stdDev(arr: number[], mean: number): number {
  if (arr.length === 0) return 0;
  return Math.sqrt(arr.reduce((a, b) => a + (b - mean) ** 2, 0) / arr.length);
}

/** Montag der Woche eines yyyy-MM-dd-Keys (UTC-sicher, keine TZ-Drift). */
function mondayOf(dateKey: string): string {
  const d = new Date(dateKey + "T12:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7; // 0 = Montag
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

interface ZoneJson {
  [k: string]: unknown;
}

/** hrZones-JSON ({zone1: sec, ...} oder {z1: sec, ...}) tolerant lesen. */
function readZones(raw: unknown): { z1: number; z2: number; z3: number; z4: number; z5: number } {
  const out = { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 };
  if (!raw || typeof raw !== "object") return out;
  const o = raw as ZoneJson;
  for (let i = 1; i <= 5; i++) {
    const v = o[`z${i}`] ?? o[`zone${i}`];
    const n = typeof v === "number" ? v : Number(v);
    if (Number.isFinite(n) && n > 0) out[`z${i}` as keyof typeof out] = n;
  }
  return out;
}

/**
 * Kernberechnung. `windowDays` = sichtbares Fenster; intern werden 120 Tage
 * Vorlauf zusaetzlich geladen, damit CTL am Fensterbeginn schon eingeschwungen
 * ist (42d-EWMA braucht ~3 Zeitkonstanten).
 */
export async function computePerformanceStats(windowDays: number): Promise<PerformanceStats> {
  const today = startOfDay(new Date());
  const todayKey = ymd(today);
  const warmupDays = 120;
  const since = subDays(today, windowDays + warmupDays);

  const [workouts, metrics, weightEntries] = await Promise.all([
    prisma.workoutSession.findMany({
      where: { date: { gte: since } },
      select: {
        date: true, durationSec: true, distanceM: true, trainingLoad: true,
        rpe: true, type: true, hrZones: true,
      },
      orderBy: { date: "asc" },
    }),
    prisma.healthMetric.findMany({
      where: { date: { gte: subDays(today, windowDays) }, kind: { in: ["vo2max", "rhr"] } },
      orderBy: { date: "asc" },
    }),
    // Gewicht wird manuell in BodyWeightEntry getrackt — HealthMetric hat keinen weight-Kind.
    // Single-User-Setup: kein userId-Filter (wie HealthMetric/WorkoutSession).
    prisma.bodyWeightEntry.findMany({
      where: { date: { gte: subDays(today, windowDays) } },
      orderBy: { date: "asc" },
      select: { date: true, weightKg: true },
    }),
  ]);

  // ---- Tages-Load-Map (inkl. Warmup-Zeitraum) ----
  const loadByDay = new Map<string, number>();
  for (const w of workouts) {
    const key = w.date.toISOString().slice(0, 10);
    const load = w.trainingLoad ?? fallbackLoad(w.durationSec, w.rpe, w.type);
    loadByDay.set(key, (loadByDay.get(key) ?? 0) + load);
  }

  // ---- CTL/ATL/TSB Tag fuer Tag (klassisches Coggan-EWMA) ----
  const lambdaCtl = Math.exp(-1 / 42);
  const lambdaAtl = Math.exp(-1 / 7);
  const totalDays = windowDays + warmupDays;
  const days: DayLoadPoint[] = [];
  let ctl = 0;
  let atl = 0;
  for (let i = totalDays; i >= 0; i--) {
    const d = subDays(today, i);
    const key = ymd(d);
    const load = loadByDay.get(key) ?? 0;
    ctl = lambdaCtl * ctl + (1 - lambdaCtl) * load;
    atl = lambdaAtl * atl + (1 - lambdaAtl) * load;
    if (i <= windowDays - 1 || i === 0) {
      days.push({
        date: key,
        load: Math.round(load * 10) / 10,
        ctl: Math.round(ctl * 10) / 10,
        atl: Math.round(atl * 10) / 10,
        tsb: Math.round((ctl - atl) * 10) / 10,
      });
    }
  }
  // dedupe falls windowDays-1 == 0 beide Bedingungen matchen
  const seen = new Set<string>();
  const daySeries = days.filter((p) => (seen.has(p.date) ? false : (seen.add(p.date), true)));

  // ---- Wochen-Aggregate (nur sichtbares Fenster) ----
  const windowStartKey = ymd(subDays(today, windowDays - 1));
  const weekMap = new Map<string, WeekAggregate & { dailyLoads: Map<string, number> }>();
  for (const w of workouts) {
    const key = w.date.toISOString().slice(0, 10);
    if (key < windowStartKey) continue;
    const wk = mondayOf(key);
    let agg = weekMap.get(wk);
    if (!agg) {
      agg = {
        weekStart: wk, load: 0, durationH: 0, distanceKm: 0, sessions: 0,
        monotony: null, strain: null,
        zones: { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 },
        dailyLoads: new Map(),
      };
      weekMap.set(wk, agg);
    }
    const load = w.trainingLoad ?? fallbackLoad(w.durationSec, w.rpe, w.type);
    agg.load += load;
    agg.durationH += w.durationSec / 3600;
    agg.distanceKm += (w.distanceM ?? 0) / 1000;
    agg.sessions += 1;
    agg.dailyLoads.set(key, (agg.dailyLoads.get(key) ?? 0) + load);
    const z = readZones(w.hrZones);
    agg.zones.z1 += z.z1 / 60;
    agg.zones.z2 += z.z2 / 60;
    agg.zones.z3 += z.z3 / 60;
    agg.zones.z4 += z.z4 / 60;
    agg.zones.z5 += z.z5 / 60;
  }

  const weeks: WeekAggregate[] = [...weekMap.values()]
    .sort((a, b) => (a.weekStart < b.weekStart ? -1 : 1))
    .map((agg) => {
      // Foster-Monotonie: mean/std der TAGES-Loads einer vollen Woche (Ruhetage = 0)
      const dayLoads: number[] = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(agg.weekStart + "T12:00:00Z");
        d.setUTCDate(d.getUTCDate() + i);
        const k = d.toISOString().slice(0, 10);
        if (k > todayKey) break; // laufende Woche: nur bisherige Tage
        dayLoads.push(agg.dailyLoads.get(k) ?? 0);
      }
      const meanLoad = dayLoads.length ? dayLoads.reduce((a, b) => a + b, 0) / dayLoads.length : 0;
      const sd = stdDev(dayLoads, meanLoad);
      const monotony = sd > 0 ? meanLoad / sd : null;
      return {
        weekStart: agg.weekStart,
        load: Math.round(agg.load),
        durationH: Math.round(agg.durationH * 10) / 10,
        distanceKm: Math.round(agg.distanceKm * 10) / 10,
        sessions: agg.sessions,
        monotony: monotony !== null ? Math.round(monotony * 100) / 100 : null,
        strain: monotony !== null ? Math.round(agg.load * monotony) : null,
        zones: {
          z1: Math.round(agg.zones.z1),
          z2: Math.round(agg.zones.z2),
          z3: Math.round(agg.zones.z3),
          z4: Math.round(agg.zones.z4),
          z5: Math.round(agg.zones.z5),
        },
      };
    });

  // ---- Metrik-Trends ----
  const byKind = (kind: string): MetricPoint[] =>
    metrics
      .filter((m) => m.kind === kind)
      .map((m) => ({ date: m.date.toISOString().slice(0, 10), value: m.value }));

  // ---- Aktuelle Kennzahlen ----
  const last = daySeries[daySeries.length - 1];
  const weekAgo = daySeries.find((p) => p.date === ymd(subDays(today, 7)));
  const currentWeekStart = mondayOf(todayKey);
  const weekLoad = weeks.find((w) => w.weekStart === currentWeekStart)?.load ?? 0;

  return {
    days: daySeries,
    weeks,
    vo2max: byKind("vo2max"),
    restingHr: byKind("rhr"),
    weight: weightEntries.map((e) => ({
      date: e.date.toISOString().slice(0, 10),
      value: e.weightKg,
    })),
    current: {
      ctl: last?.ctl ?? 0,
      atl: last?.atl ?? 0,
      tsb: last?.tsb ?? 0,
      formZone: formZone(last?.tsb ?? 0),
      rampRate: last && weekAgo ? Math.round((last.ctl - weekAgo.ctl) * 10) / 10 : 0,
      weekLoad,
    },
  };
}
