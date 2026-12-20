/**
 * Effektive Tagesempfehlung: Coach (CoachDayRecommendation, per MCP gesetzt) schlaegt die
 * automatische Empfehlung (HRV/ACWR/Schlaf). Die Auto-Empfehlung wird zusaetzlich am
 * gespeicherten Wochenplan gekappt (keine hard-Einheit -> max. moderate, Ruhetag -> max. easy)
 * und immer als `autoSuggestion` mitgeliefert. Ohne Coach-Eintrag wird eine coachNote des
 * Wochenplans mitgegeben (UI zeigt sie prominent ueber der Auto-Empfehlung).
 */

export type Level = "recover" | "easy" | "moderate" | "hard";
export const LEVELS: Level[] = ["recover", "easy", "moderate", "hard"];
const LABEL: Record<Level, string> = { recover: "Erholung", easy: "Locker", moderate: "Moderates Training", hard: "Hart trainieren" };

export interface AutoRec {
  level: Level | string;
  headline: string;
  reason?: string[];
  focus?: string;
  reminders?: string[];
  rationale?: string[];
}
export interface CoachRec { level: Level; headline: string; focus: string; reasons: string[]; reminders: string[] }
export interface PlanDayInfo {
  sessions: Array<{ title?: string; type?: string; hard?: boolean }>;
  coachNote?: string | null;
}
export type Kind = "today" | "tomorrow";

export type Effective = AutoRec & {
  source: "coach" | "auto";
  /** was der Algorithmus (gekappt am Plan) gesagt haette */
  autoSuggestion: AutoRec;
  coachNote?: string | null;
};

const rank = (l: string) => Math.max(0, LEVELS.indexOf(l as Level));
const isTraining = (s: { type?: string }) => !["mobility", "rest"].includes((s.type ?? "").toLowerCase());

/** Hoechstes Level, das der Wochenplan fuer den Tag zulaesst; null = kein Plan fuer den Tag. */
export function planMaxLevel(plan: PlanDayInfo | null): Level | null {
  if (!plan) return null;
  const training = plan.sessions.filter(isTraining);
  if (training.length === 0) return "easy";
  return training.some((s) => s.hard === true) ? "hard" : "moderate";
}

export function capAutoByPlan(auto: AutoRec, plan: PlanDayInfo | null, kind: Kind): AutoRec {
  const max = planMaxLevel(plan);
  if (!max || rank(auto.level) <= rank(max)) return auto;
  const titles = (plan?.sessions ?? []).filter(isTraining).map((s) => s.title).filter(Boolean).join(", ");
  const note = titles
    ? "Gekappt: Laut Wochenplan steht keine intensive Einheit an."
    : "Gekappt: Laut Wochenplan ist Ruhetag.";
  return {
    ...auto,
    level: max,
    headline: `${kind === "tomorrow" ? "Morgen: " : ""}${LABEL[max]}`,
    focus: titles ? `Laut Wochenplan: ${titles}` : "Laut Wochenplan Ruhetag — locker bewegen, erholen.",
    ...(auto.reason ? { reason: [note, ...auto.reason] } : {}),
    ...(auto.rationale ? { rationale: [note, ...auto.rationale] } : {}),
  };
}

export function resolveRecommendation(kind: Kind, auto: AutoRec, coach: CoachRec | null, plan: PlanDayInfo | null): Effective {
  const capped = capAutoByPlan(auto, plan, kind);
  if (coach) {
    return {
      level: coach.level,
      headline: coach.headline,
      focus: coach.focus,
      reminders: coach.reminders,
      ...(kind === "today" ? { reason: coach.reasons } : { rationale: coach.reasons, reason: coach.reasons }),
      source: "coach",
      autoSuggestion: capped,
    };
  }
  return { ...capped, source: "auto", autoSuggestion: capped, coachNote: plan?.coachNote ?? null };
}

/** Coach-Eintraege + Plan-Tage fuer die angegebenen Daten (yyyy-MM-dd). */
export async function loadRecommendationInputs(userId: string, dates: string[]) {
  const coach = new Map<string, CoachRec>();
  const plan = new Map<string, PlanDayInfo>();
  if (!dates.length) return { coach, plan };
  const { prisma } = await import("@/lib/db/prisma"); // dynamisch: Modul bleibt ohne DB testbar
  const sorted = [...dates].sort();
  const from = new Date(`${sorted[0]}T00:00:00Z`);
  const to = new Date(`${sorted[sorted.length - 1]}T23:59:59Z`);
  const [recs, plans] = await Promise.all([
    prisma.coachDayRecommendation.findMany({ where: { userId, date: { gte: from, lte: to } } }),
    prisma.weeklyPlan.findMany({
      where: { userId, weekStart: { gte: new Date(from.getTime() - 7 * 86400000), lte: to } },
      select: { proposedSlots: true },
    }),
  ]);
  for (const r of recs) {
    coach.set(r.date.toISOString().slice(0, 10), {
      level: (LEVELS.includes(r.level as Level) ? r.level : "moderate") as Level,
      headline: r.headline, focus: r.focus, reasons: r.reasons, reminders: r.reminders,
    });
  }
  for (const p of plans) {
    const days = (p.proposedSlots as { days?: Array<{ date: string; sessions?: PlanDayInfo["sessions"]; coachNote?: string }> } | null)?.days;
    for (const d of days ?? []) {
      if (dates.includes(d.date)) plan.set(d.date, { sessions: d.sessions ?? [], coachNote: d.coachNote ?? null });
    }
  }
  return { coach, plan };
}

/** Bequem-Funktion fuer die APIs: heute + morgen aufloesen. */
export async function getEffectiveRecommendations(
  userId: string,
  todayKey: string,
  tomorrowKey: string,
  autoToday: AutoRec,
  autoTomorrow: AutoRec,
): Promise<{ today: Effective; tomorrow: Effective }> {
  const { coach, plan } = await loadRecommendationInputs(userId, [todayKey, tomorrowKey]);
  return {
    today: resolveRecommendation("today", autoToday, coach.get(todayKey) ?? null, plan.get(todayKey) ?? null),
    tomorrow: resolveRecommendation("tomorrow", autoTomorrow, coach.get(tomorrowKey) ?? null, plan.get(tomorrowKey) ?? null),
  };
}
