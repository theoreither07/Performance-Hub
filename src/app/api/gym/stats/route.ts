/**
 * GET /api/gym/stats?days=180 — Kraft-Statistiken aus StrengthSet.
 *
 * Liefert: Wochen-Aggregate (Volumen, Saetze, Trainingstage), Kennzahlen der
 * laufenden Woche, pro Uebung Best-e1RM (Epley) aktuell vs. vor 4 Wochen und
 * die e1RM-Zeitreihe (max pro Tag) fuer Progressions-Charts.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { subDays, startOfDay, format } from "date-fns";
import { e1rm } from "@/lib/gym/parse-alpha";

export const dynamic = "force-dynamic";

function mondayOf(dateKey: string): string {
  const d = new Date(dateKey + "T12:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export async function GET(req: Request) {
  await getCurrentUser();
  const { searchParams } = new URL(req.url);
  const days = Math.min(730, Math.max(14, Number(searchParams.get("days") ?? "180")));
  const since = startOfDay(subDays(new Date(), days - 1));

  const sets = await prisma.strengthSet.findMany({
    where: { date: { gte: since } },
    orderBy: { date: "asc" },
  });

  const todayKey = format(new Date(), "yyyy-MM-dd");
  const thisMonday = mondayOf(todayKey);
  const round1 = (n: number) => Math.round(n * 10) / 10;
  // 10RM aus dem geschaetzten 1RM (Epley invers fuer 10 Wdh).
  const tenRmFrom1Rm = (oneRm: number) => oneRm / (1 + 10 / 30);

  // ---- Wochen-Aggregate ----
  const weekMap = new Map<string, { volume: number; sets: number; days: Set<string> }>();
  // ---- Pro Uebung, pro Tag ----
  interface DayEx {
    sets: number;
    topWeight: number | null;   // schwerstes Set des Tages
    topReps: number | null;     // Wdh zu diesem schwersten Set
    bestE1rm: number | null;    // bestes geschaetztes 1RM des Tages
    bestWeight: number | null;  // Gewicht/Wdh des besten-1RM-Sets
    bestReps: number | null;
  }
  interface ExAgg {
    exercise: string;
    lastDate: string;
    totalSets: number;
    bestWeight: number | null;
    days: Map<string, DayEx>;
  }
  const exMap = new Map<string, ExAgg>();

  for (const s of sets) {
    const key = s.date.toISOString().slice(0, 10);
    const wk = mondayOf(key);
    let w = weekMap.get(wk);
    if (!w) { w = { volume: 0, sets: 0, days: new Set() }; weekMap.set(wk, w); }
    w.sets += 1;
    w.days.add(key);
    if (s.weightKg && s.reps) w.volume += s.weightKg * s.reps;

    let ex = exMap.get(s.exercise);
    if (!ex) {
      ex = { exercise: s.exercise, lastDate: key, totalSets: 0, bestWeight: null, days: new Map() };
      exMap.set(s.exercise, ex);
    }
    ex.totalSets += 1;
    if (key > ex.lastDate) ex.lastDate = key;
    if (s.weightKg !== null && (ex.bestWeight === null || s.weightKg > ex.bestWeight)) ex.bestWeight = s.weightKg;

    let de = ex.days.get(key);
    if (!de) { de = { sets: 0, topWeight: null, topReps: null, bestE1rm: null, bestWeight: null, bestReps: null }; ex.days.set(key, de); }
    de.sets += 1;
    if (s.weightKg !== null && (de.topWeight === null || s.weightKg > de.topWeight)) {
      de.topWeight = s.weightKg;
      de.topReps = s.reps;
    }
    if (s.weightKg && s.reps && s.reps <= 15) {
      const est = e1rm(s.weightKg, s.reps);
      if (de.bestE1rm === null || est > de.bestE1rm) { de.bestE1rm = est; de.bestWeight = s.weightKg; de.bestReps = s.reps; }
    }
  }

  const weeks = [...weekMap.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([weekStart, w]) => ({
      weekStart,
      volume: Math.round(w.volume),
      sets: w.sets,
      sessions: w.days.size,
    }));

  const fourWeeksAgo = format(subDays(new Date(), 28), "yyyy-MM-dd");
  const exercises = [...exMap.values()]
    .map((ex) => {
      const series = [...ex.days.entries()]
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
        .map(([date, de]) => ({
          date,
          e1rm: de.bestE1rm !== null ? round1(de.bestE1rm) : null,
          tenRm: de.bestE1rm !== null ? round1(tenRmFrom1Rm(de.bestE1rm)) : null,
          topWeight: de.topWeight,
          weightKg: de.bestWeight,
          reps: de.bestReps,
        }));
      const e1Series = series.filter((p) => p.e1rm !== null) as { date: string; e1rm: number }[];
      const recent = e1Series.filter((p) => p.date >= fourWeeksAgo);
      const older = e1Series.filter((p) => p.date < fourWeeksAgo);
      const currentE1rm = recent.length ? Math.max(...recent.map((p) => p.e1rm)) : null;
      const prevE1rm = older.length ? Math.max(...older.map((p) => p.e1rm)) : null;
      return {
        exercise: ex.exercise,
        lastDate: ex.lastDate,
        totalSets: ex.totalSets,
        bestWeight: ex.bestWeight,
        currentE1rm: currentE1rm !== null ? round1(currentE1rm) : null,
        currentTenRm: currentE1rm !== null ? round1(tenRmFrom1Rm(currentE1rm)) : null,
        deltaE1rm: currentE1rm !== null && prevE1rm !== null ? round1(currentE1rm - prevE1rm) : null,
        series,
      };
    })
    .sort((a, b) => (a.lastDate > b.lastDate ? -1 : a.lastDate < b.lastDate ? 1 : b.totalSets - a.totalSets));

  // ---- Trainings-Uebersicht pro Tag (neueste zuerst) ----
  const sessMap = new Map<string, Map<string, DayEx>>();
  for (const ex of exMap.values()) {
    for (const [date, de] of ex.days) {
      let m = sessMap.get(date);
      if (!m) { m = new Map(); sessMap.set(date, m); }
      m.set(ex.exercise, de);
    }
  }
  const sessions = [...sessMap.entries()]
    .sort((a, b) => (a[0] > b[0] ? -1 : 1))
    .map(([date, m]) => {
      const exs = [...m.entries()]
        .map(([exercise, de]) => ({
          exercise,
          sets: de.sets,
          topWeight: de.topWeight,
          topReps: de.topReps,
          e1rm: de.bestE1rm !== null ? round1(de.bestE1rm) : null,
        }))
        .sort((a, b) => b.sets - a.sets || (b.topWeight ?? 0) - (a.topWeight ?? 0));
      const volume = [...m.values()].reduce((acc, de) => acc + (de.topWeight ?? 0) * (de.topReps ?? 0), 0);
      return {
        date,
        totalSets: exs.reduce((s, e) => s + e.sets, 0),
        exerciseCount: exs.length,
        volume: Math.round(volume),
        exercises: exs,
      };
    });

  const currentWeek = weekMap.get(thisMonday);

  return NextResponse.json({
    totalSets: sets.length,
    weeks,
    exercises,
    sessions,
    current: {
      weekVolume: currentWeek ? Math.round(currentWeek.volume) : 0,
      weekSets: currentWeek?.sets ?? 0,
      weekSessions: currentWeek?.days.size ?? 0,
      lastImport: sets.length ? sets[sets.length - 1].createdAt.toISOString() : null,
    },
  });
}
