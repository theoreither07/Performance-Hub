/**
 * Plan gegen Ist: gleicht die Einheiten eines Wochenplans (proposedSlots) mit den
 * tatsaechlich absolvierten Workouts (Garmin/manuell) ab.
 *
 * Zuordnung je Sportart (Lauf / Rad / Kraft):
 *  1. gleicher Tag -> "done" (oder "partial", wenn deutlich kuerzer als geplant)
 *  2. noch freies Workout derselben Sportart an einem anderen Tag der Woche -> "moved"
 *  3. sonst: Tag vorbei -> "missed", heute -> "open", Zukunft -> "upcoming"
 * Mobility/Ruhetag werden nicht bewertet ("na"). Uebrige Workouts = "extra".
 */

export type Sport = "run" | "ride" | "strength" | "brick" | "other";
export type SessionStatus = "done" | "partial" | "moved" | "missed" | "open" | "upcoming" | "na";

export interface PlanSessionLike {
  type?: string;
  title?: string;
  cardio?: { subType?: string; distanceKm?: number; durationMin?: number } | null;
}
export interface PlanDayLike {
  date: string;
  sessions?: PlanSessionLike[];
}
export interface WorkoutLike {
  id: string;
  date: string; // yyyy-MM-dd
  type: string;
  name?: string | null;
  durationSec: number;
  distanceM?: number | null;
}

export interface SessionCompliance {
  date: string;
  index: number; // Index in day.sessions
  title: string;
  sport: Sport;
  status: SessionStatus;
  workout?: { id: string; date: string; type: string; name: string | null; durationMin: number; distanceKm: number | null };
  note?: string;
}

export interface WeekCompliance {
  sessions: SessionCompliance[];
  extra: Array<{ date: string; type: string; name: string | null; durationMin: number; distanceKm: number | null }>;
  /** faellige Einheiten (Tag <= heute, ohne "na"/"open") */
  due: number;
  /** done + moved + partial */
  completed: number;
  missed: number;
  /** completed / due in %, null wenn nichts faellig */
  pct: number | null;
}

const PARTIAL_RATIO = 0.7;

export function sessionSport(s: PlanSessionLike): Sport | null {
  const type = (s.type ?? "").toLowerCase();
  if (type === "mobility" || type === "rest") return null;
  const sub = (s.cardio?.subType ?? "").toLowerCase();
  const title = (s.title ?? "").toLowerCase();
  if (sub.includes("brick") || /koppel/.test(title)) return "brick";
  if (type === "strength") return "strength";
  const t = `${sub} ${title}`;
  if (/ride|cycl|bike|rad\b|rad |ausfahrt|ergometer/.test(t)) return "ride";
  if (/run|lauf|long run/.test(t)) return "run";
  return type === "cardio" || type === "long_cardio" ? "other" : null;
}

export function workoutSport(type: string): Sport {
  const t = type.toLowerCase();
  if (/run/.test(t)) return "run";
  if (/cycl|bik|ride|spinning/.test(t)) return "ride";
  if (/strength|weight|gym|fitness_equipment/.test(t)) return "strength";
  return "other";
}

function fits(sport: Sport, w: WorkoutLike): boolean {
  const ws = workoutSport(w.type);
  if (sport === "brick") return ws === "run" || ws === "ride";
  if (sport === "other") return ws === "other";
  return ws === sport;
}

function shortfall(s: PlanSessionLike, w: WorkoutLike): string | null {
  const plannedKm = s.cardio?.distanceKm;
  const plannedMin = s.cardio?.durationMin;
  const km = w.distanceM ? w.distanceM / 1000 : null;
  const min = w.durationSec / 60;
  if (plannedKm && km !== null && km < plannedKm * PARTIAL_RATIO) return `${km.toFixed(1)} statt ${plannedKm} km`;
  if (!plannedKm && plannedMin && min < plannedMin * PARTIAL_RATIO) return `${Math.round(min)} statt ${plannedMin} min`;
  if (plannedKm && km === null && plannedMin && min < plannedMin * PARTIAL_RATIO) return `${Math.round(min)} statt ${plannedMin} min`;
  return null;
}

const wInfo = (w: WorkoutLike) => ({
  id: w.id,
  date: w.date,
  type: w.type,
  name: w.name ?? null,
  durationMin: Math.round(w.durationSec / 60),
  distanceKm: w.distanceM ? Math.round(w.distanceM / 100) / 10 : null,
});

export function computeCompliance(days: PlanDayLike[], workouts: WorkoutLike[], today: string): WeekCompliance {
  const used = new Set<string>();
  const sessions: SessionCompliance[] = [];
  const pending: SessionCompliance[] = [];
  const planned: Array<{ c: SessionCompliance; s: PlanSessionLike }> = [];

  for (const d of days) {
    (d.sessions ?? []).forEach((s, index) => {
      const sport = sessionSport(s);
      const c: SessionCompliance = { date: d.date, index, title: s.title ?? "", sport: sport ?? "other", status: "na" };
      sessions.push(c);
      if (sport) planned.push({ c, s });
    });
  }

  // 1) gleicher Tag
  for (const { c, s } of planned) {
    const w = workouts.find((x) => !used.has(x.id) && x.date === c.date && fits(c.sport, x));
    if (!w) {
      pending.push(c);
      continue;
    }
    used.add(w.id);
    c.workout = wInfo(w);
    const short = c.sport === "strength" ? null : shortfall(s, w);
    c.status = short ? "partial" : "done";
    if (short) c.note = short;
  }

  // 2) an einem anderen Tag der Woche erledigt (verschoben)
  for (const c of pending) {
    const w = workouts.find((x) => !used.has(x.id) && fits(c.sport, x) && x.date <= today);
    if (w && c.date <= today) {
      used.add(w.id);
      c.workout = wInfo(w);
      c.status = "moved";
      c.note = `am ${w.date} gemacht`;
      continue;
    }
    // 3) offen
    c.status = c.date < today ? "missed" : c.date === today ? "open" : "upcoming";
  }

  const due = sessions.filter((c) => c.status !== "na" && c.status !== "open" && c.status !== "upcoming").length;
  const completed = sessions.filter((c) => c.status === "done" || c.status === "partial" || c.status === "moved").length;
  const missed = sessions.filter((c) => c.status === "missed").length;
  const extra = workouts.filter((w) => !used.has(w.id)).map(({ date, type, name, durationSec, distanceM }) => ({
    date, type, name: name ?? null,
    durationMin: Math.round(durationSec / 60),
    distanceKm: distanceM ? Math.round(distanceM / 100) / 10 : null,
  }));
  return { sessions, extra, due, completed, missed, pct: due ? Math.round((completed / due) * 100) : null };
}

/** Kurzfassung fuer den Coach-Prompt (eine Zeile pro faelliger Einheit). */
export function complianceText(c: WeekCompliance): string {
  const label: Record<SessionStatus, string> = {
    done: "erledigt", partial: "teilweise", moved: "verschoben erledigt", missed: "VERPASST",
    open: "heute offen", upcoming: "kommt noch", na: "",
  };
  const lines = c.sessions
    .filter((s) => s.status !== "na" && s.status !== "upcoming")
    .map((s) => `${s.date} ${s.title}: ${label[s.status]}${s.note ? ` (${s.note})` : ""}`);
  for (const e of c.extra) lines.push(`${e.date} zusaetzlich: ${e.type}${e.name ? ` "${e.name}"` : ""} ${e.durationMin} min${e.distanceKm ? ` ${e.distanceKm} km` : ""}`);
  if (c.pct !== null) lines.push(`Erfuellung bisher: ${c.completed}/${c.due} faellige Einheiten (${c.pct} %)`);
  return lines.length ? lines.join("\n") : "Noch nichts faellig.";
}

/** Laedt die Workouts der Woche (Mo-So) und gleicht sie mit den Plan-Tagen ab. */
export async function loadWeekCompliance(weekStartKey: string, days: PlanDayLike[], today: string): Promise<WeekCompliance> {
  const { prisma } = await import("@/lib/db/prisma");
  const from = new Date(`${weekStartKey}T00:00:00Z`);
  const to = new Date(from.getTime() + 7 * 86400000);
  const ws = await prisma.workoutSession.findMany({
    where: { date: { gte: from, lt: to } },
    select: { id: true, date: true, type: true, name: true, durationSec: true, distanceM: true },
    orderBy: { startTime: "asc" },
  });
  return computeCompliance(
    days,
    ws.map((w) => ({ ...w, date: w.date.toISOString().slice(0, 10) })),
    today,
  );
}
