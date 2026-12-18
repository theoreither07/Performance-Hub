/**
 * Wochenplaner = Tagesplanung. Gemeinsame Logik fuer
 *  - POST /api/coach/week-plan/schedule ("Meine Trainings einplanen"),
 *  - den Generieren-Button im Wochenplaner (gleiche Route, apply=false),
 *  - das Anpassen eines Tagesplans per Feedback (refineWeekPlanForUser).
 *
 * Nach der KI-Antwort prueft checkWeekSchedule die harten Regeln im Code; bei
 * Verstoessen bekommt die KI einen Korrekturdurchgang mit der Fehlerliste.
 */
import { prisma } from "@/lib/db/prisma";
import { addDays, differenceInCalendarDays, format, startOfDay, startOfWeek, subDays } from "date-fns";
import { fetchEventsForRange } from "@/lib/api/google-calendar";
import { completeWithAnthropicFirst } from "@/lib/ai/client";
import { parseWeekDraftResponse, type WeekDraftPlan } from "@/lib/ai/week-plan-draft-prompt";
import {
  buildWeekScheduleSystemPrompt,
  buildWeekScheduleUserPrompt,
  phaseFor,
  type WeekScheduleCtx,
} from "@/lib/ai/week-schedule-prompt";
import { applyWeekPlanForUser } from "@/lib/coach/week-plan-apply";
import { checkWeekSchedule } from "@/lib/coach/week-schedule-check";
import { computeSicknessTimeline } from "@/lib/coach/sickness-timeline";
import { complianceText, loadWeekCompliance, type PlanDayLike, type WeekCompliance } from "@/lib/coach/plan-compliance";
import { loadNutritionPlan, nutritionPlanText } from "@/lib/nutrition/plan";

const DOW_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const EXAM_RE = /pr[üu]fung|klausur|\btest\b|exam/i;

export interface ScheduleWeekOpts {
  weekStart?: string;
  trainings?: string;
  apply: boolean;
  commuteMinutes?: number | null;
  refine?: { previousPlan: WeekDraftPlan; feedback: string };
}

export type ScheduleWeekResult =
  | {
      ok: true;
      weekStart: string;
      provider: string;
      model: string;
      plan: WeekDraftPlan;
      /** Regelverstoesse, die auch nach dem Korrekturdurchgang bleiben */
      warnings: string[];
      applied: boolean;
      applyResult?: unknown;
      applyError?: string;
    }
  | { error: string; status?: number };

/** true = Plan ohne Uhrzeiten (Tagesplanung) */
export function isDayPlan(plan: WeekDraftPlan | null | undefined): boolean {
  if (!plan || !Array.isArray(plan.days)) return false;
  return plan.days.every((d) => (d.sessions ?? []).every((s) => !s.start));
}

export interface WeekScheduleContext {
  ctx: WeekScheduleCtx;
  /** Plan gegen Ist des bestehenden Plans dieser Woche (null = kein Plan / Woche noch nicht begonnen) */
  compliance: WeekCompliance | null;
  planMonday: Date;
  weekStartKey: string;
  todayKey: string;
  intensityVariant: string | null;
}

/**
 * Sammelt alle Fakten fuer die Tagesplanung einer Woche (auch fuer Claude via
 * /api/mcp/coach-plan). Nichts wird geschaetzt — fehlende Werte bleiben leer.
 */
export async function buildWeekScheduleContext(
  userId: string,
  opts: Pick<ScheduleWeekOpts, "weekStart" | "trainings" | "commuteMinutes" | "refine">,
): Promise<WeekScheduleContext> {
  const now = new Date();
  const todayKey = format(now, "yyyy-MM-dd");

  // Ziel-Woche: default AKTUELLE Woche
  const mondayLocal = opts.weekStart
    ? startOfWeek(new Date(opts.weekStart + "T12:00:00"), { weekStartsOn: 1 })
    : startOfWeek(now, { weekStartsOn: 1 });
  // UTC-noon fuer @db.Date (TZ-Konvention wie week-plan/draft)
  const planMonday = new Date(Date.UTC(mondayLocal.getFullYear(), mondayLocal.getMonth(), mondayLocal.getDate(), 12, 0, 0));
  const weekStartKey = format(planMonday, "yyyy-MM-dd");
  const weekEndKey = format(addDays(planMonday, 6), "yyyy-MM-dd");

  // Heimweg speichern, wenn mitgeschickt (vom User angegeben, nie geschaetzt)
  if (opts.commuteMinutes !== undefined) {
    await prisma.trainingProfile.upsert({
      where: { userId },
      update: { commuteMinutes: opts.commuteMinutes },
      create: { userId, commuteMinutes: opts.commuteMinutes },
    });
  }

  const weekEndExclusive = addDays(planMonday, 7);
  const [profile, longTermGoals, recentWorkouts, recentStrength, privateGoals, deadlines, metrics, sickMetrics] = await Promise.all([
    prisma.trainingProfile.findUnique({ where: { userId } }),
    prisma.longTermGoal.findMany({
      where: { userId, active: true },
      select: { name: true, type: true, targetDate: true },
      orderBy: { targetDate: "asc" },
    }),
    prisma.workoutSession.findMany({
      where: { date: { gte: startOfDay(subDays(now, 14)) } },
      select: { date: true, type: true, name: true, durationSec: true, distanceM: true, trainingLoad: true },
      orderBy: { date: "asc" },
    }),
    prisma.strengthSet.findMany({
      where: { date: { gte: startOfDay(subDays(now, 7)) } },
      select: { date: true, exercise: true },
      orderBy: { date: "asc" },
    }),
    prisma.goal.findMany({
      where: { userId, area: "PRIVATE", doneAt: null },
      select: { id: true, parentId: true, title: true, targetDate: true, description: true },
    }),
    prisma.fhDeadline.findMany({
      where: { userId, due: { gte: subDays(planMonday, 1), lt: addDays(weekEndExclusive, 1) } },
      select: { title: true, due: true, kind: true },
    }),
    prisma.healthMetric.findMany({
      where: {
        date: { gte: startOfDay(subDays(now, 7)) },
        kind: { in: ["training_readiness", "hrv_overnight", "sleep_score", "rhr"] },
      },
      select: { date: true, kind: true, value: true },
      orderBy: { date: "asc" },
    }),
    // 35 Tage fuer den Krankheitsverlauf (28-Tage-HRV-Baseline + 7-Tage-Fenster)
    prisma.healthMetric.findMany({
      where: { date: { gte: startOfDay(subDays(now, 36)) } },
      select: { date: true, kind: true, value: true },
      orderBy: { date: "asc" },
    }),
  ]);

  // Krankheitsverlauf: 7 Tage vor dem ersten planbaren Tag (Plan-Montag oder morgen)
  const metricsByDate: Record<string, Record<string, number>> = {};
  for (const m of sickMetrics) (metricsByDate[format(m.date, "yyyy-MM-dd")] ??= {})[m.kind] = m.value;
  const anchor = planMonday > now ? planMonday : startOfDay(addDays(now, 1));
  const sick = computeSicknessTimeline(metricsByDate, anchor);
  const sickness: WeekScheduleCtx["sickness"] =
    sick.hadRecentSickness || (sick.rampUpStage !== "full" && sick.rampUpStage !== "none")
      ? {
          firstPlanDay: format(anchor, "yyyy-MM-dd"),
          daysSinceSickness: sick.daysSinceSickness,
          rampUpStage: sick.rampUpStage,
          rationale: sick.rampUpRationale,
          days: sick.days.filter((d) => d.isSick).map((d) => ({ date: d.date, markers: d.markers })),
        }
      : null;

  // Kalender: FH-Lehrveranstaltungen (CIS-Abgleich) getrennt von sonstigen Terminen
  let days: WeekScheduleCtx["days"] = [];
  const examsFromCal: { date: string; title: string }[] = [];
  try {
    const events = await fetchEventsForRange(planMonday, weekEndExclusive);
    const byDate: Record<string, typeof events> = {};
    for (const e of events) (byDate[e.start.slice(0, 10)] ??= []).push(e);
    days = Array.from({ length: 7 }, (_, i) => {
      const key = format(addDays(planMonday, i), "yyyy-MM-dd");
      // Ohne eigene Coach-Eintraege und ohne Reclaim-Gewohnheits-Platzhalter
      const list = (byDate[key] ?? []).filter((e) => !e.coachManaged && !e.googleEventId?.startsWith("reclaim0habit"));
      const fh = list.filter((e) => e.fhLecture && !e.allDay).sort((a, b) => a.start.localeCompare(b.start));
      for (const e of fh) if (/EXAM/i.test(e.title)) examsFromCal.push({ date: key, title: `${e.title} (CIS)` });
      return {
        date: key,
        dow: DOW_DE[i],
        fh: fh.length
          ? {
              from: fh[0].start.slice(11, 16),
              to: fh.reduce((m, e) => (e.end > m ? e.end : m), fh[0].end).slice(11, 16),
              titles: fh.map((e) => e.title),
            }
          : null,
        other: list
          .filter((e) => !e.fhLecture)
          .map((e) => (e.allDay ? `${e.title} (ganztaegig)` : `${e.start.slice(11, 16)}-${e.end.slice(11, 16)} ${e.title}`)),
      };
    });
  } catch {
    days = Array.from({ length: 7 }, (_, i) => ({
      date: format(addDays(planMonday, i), "yyyy-MM-dd"),
      dow: DOW_DE[i],
      fh: null,
      other: [],
    }));
  }

  const exams = [
    ...deadlines
      .filter((d) => d.due && (EXAM_RE.test(d.title) || EXAM_RE.test(d.kind ?? "")))
      .map((d) => ({ date: format(d.due!, "yyyy-MM-dd"), title: d.title })),
    ...examsFromCal,
  ].sort((a, b) => a.date.localeCompare(b.date));

  // Hauptwettkampf = naechstes aktives Rennen; Phase vorab berechnen
  const races = longTermGoals
    .filter((g) => g.type === "race" && g.targetDate && format(g.targetDate, "yyyy-MM-dd") >= todayKey)
    .map((g) => ({ name: g.name, date: format(g.targetDate!, "yyyy-MM-dd") }));
  const main = races[0] ?? null;
  const weeksTo = main ? Math.floor(differenceInCalendarDays(new Date(`${main.date}T12:00:00`), planMonday) / 7) : 0;

  // Intensitaets-Wechsel A/B Woche fuer Woche (Anker im Profil: weeklyPlan.intensityRotation)
  const rot = (profile?.weeklyPlan as { intensityRotation?: { anchorWeekStart?: string; anchorVariant?: "A" | "B" } } | null)
    ?.intensityRotation;
  let intensityVariant: string | null = null;
  if (rot?.anchorWeekStart && (rot.anchorVariant === "A" || rot.anchorVariant === "B")) {
    const weeks = Math.round(differenceInCalendarDays(planMonday, new Date(`${rot.anchorWeekStart}T12:00:00Z`)) / 7);
    const same = ((weeks % 2) + 2) % 2 === 0;
    const v = same ? rot.anchorVariant : rot.anchorVariant === "A" ? "B" : "A";
    intensityVariant = v === "A"
      ? "Woche A — intensives Rad = SCHWELLE, intensives Laufen = INTERVALLE"
      : "Woche B — intensives Laufen = SCHWELLE, intensives Rad = INTERVALLE";
  }

  // Private Ziele: nur Blaetter
  const parents = new Set(privateGoals.map((g) => g.parentId).filter(Boolean));
  const leafGoals = privateGoals.filter((g) => !parents.has(g.id));

  const rec = new Map<string, { readiness: number | null; hrv: number | null; sleepScore: number | null; rhr: number | null }>();
  for (const m of metrics) {
    const k = m.date.toISOString().slice(0, 10);
    const r = rec.get(k) ?? { readiness: null, hrv: null, sleepScore: null, rhr: null };
    if (m.kind === "training_readiness") r.readiness = m.value;
    if (m.kind === "hrv_overnight") r.hrv = m.value;
    if (m.kind === "sleep_score") r.sleepScore = m.value;
    if (m.kind === "rhr") r.rhr = m.value;
    rec.set(k, r);
  }

  const strengthByDate = new Map<string, Set<string>>();
  for (const s of recentStrength) {
    const k = s.date.toISOString().slice(0, 10);
    (strengthByDate.get(k) ?? strengthByDate.set(k, new Set()).get(k)!).add(s.exercise);
  }

  const ctx: WeekScheduleCtx = {
    weekStart: weekStartKey,
    weekEnd: weekEndKey,
    today: todayKey,
    trainingsText: opts.trainings ?? "",
    days,
    commuteMinutes: profile?.commuteMinutes ?? null,
    exams,
    restDays: profile?.restDays ?? [],
    maxHr: profile?.maxHr ?? null,
    weeklyTargets: profile
      ? {
          strengthPerWeek: profile.strengthPerWeek,
          runsPerWeek: profile.runsPerWeek,
          longRunKm: profile.longRunKm ?? null,
          shortRunKm: profile.shortRunKm ?? null,
        }
      : null,
    goals: profile?.goals ?? null,
    weeklyTemplateMarkdown: profile?.weeklyTemplateMarkdown ?? null,
    intensityVariant,
    mainRace: main ? { ...main, weeksTo, phase: phaseFor(weeksTo) } : null,
    otherRaces: races.slice(1),
    privateGoals: leafGoals.map((g) => ({
      title: g.title,
      targetDate: g.targetDate ? format(g.targetDate, "yyyy-MM-dd") : null,
      description: g.description,
    })),
    recovery: [...rec.entries()].map(([date, r]) => ({ date, ...r })),
    recentWorkouts: recentWorkouts.map((w) => ({
      date: w.date.toISOString().slice(0, 10),
      type: w.type,
      name: w.name,
      durationMin: Math.round(w.durationSec / 60),
      distanceKm: w.distanceM ? Math.round(w.distanceM / 100) / 10 : null,
      load: w.trainingLoad ?? null,
    })),
    recentStrength: [...strengthByDate.entries()].map(([date, exercises]) => ({
      date, exercises: [...exercises],
    })),
    refine: opts.refine,
    sickness,
  };
  // Plan gegen Ist: nur wenn die Woche schon laeuft und es einen Plan gibt
  let compliance: WeekCompliance | null = null;
  if (weekStartKey <= todayKey) {
    const existing = await prisma.weeklyPlan.findUnique({
      where: { userId_weekStart: { userId, weekStart: planMonday } },
      select: { proposedSlots: true },
    });
    const pdays = (existing?.proposedSlots as { days?: PlanDayLike[] } | null)?.days;
    if (Array.isArray(pdays)) {
      compliance = await loadWeekCompliance(weekStartKey, pdays, todayKey);
      ctx.planVsActual = complianceText(compliance);
    }
  }
  // Ernaehrungsziele je Tag (aus dem gespeicherten Plan der Woche) + Rueckblick
  try {
    ctx.nutrition = nutritionPlanText(await loadNutritionPlan(userId, weekStartKey, todayKey));
  } catch (e) {
    console.warn("[week-schedule] Ernaehrung nicht ladbar:", e);
  }
  return { ctx, planMonday, weekStartKey, todayKey, intensityVariant, compliance };
}

export async function scheduleWeekForUser(userId: string, opts: ScheduleWeekOpts): Promise<ScheduleWeekResult> {
  const now = new Date();
  const { ctx, planMonday, weekStartKey, todayKey, intensityVariant } = await buildWeekScheduleContext(userId, opts);

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: buildWeekScheduleSystemPrompt() },
    { role: "user", content: buildWeekScheduleUserPrompt(ctx) },
  ];
  // Mengen-Pruefung (2 intensive Einheiten) nur, wenn die ganze Woche noch planbar ist
  const checkOpts = { today: todayKey, requireIntensity: intensityVariant !== null && weekStartKey >= todayKey && !ctx.sickness };

  let aiResult = await completeWithAnthropicFirst(messages, 6000);
  let parsed = parseWeekDraftResponse(aiResult.text);
  if (!parsed || !Array.isArray(parsed.days)) {
    return { error: "Einplanungs-Antwort war kein gueltiges JSON — bitte erneut versuchen.", status: 502 };
  }

  // Harte Regeln im Code pruefen; bei Verstoss ein Korrekturdurchgang
  let warnings = checkWeekSchedule(parsed, checkOpts);
  if (warnings.length) {
    try {
      const retry = await completeWithAnthropicFirst(
        [
          ...messages,
          { role: "assistant", content: aiResult.text },
          {
            role: "user",
            content: `Dein Plan verletzt diese Regeln:\n${warnings.map((w) => `- ${w}`).join("\n")}\n\nKorrigiere den Plan (Einheiten auf andere Tage verschieben, nichts weglassen) und gib das komplette JSON erneut zurueck. KEIN Vor-/Nachtext.`,
          },
        ],
        6000,
      );
      const p2 = parseWeekDraftResponse(retry.text);
      if (p2 && Array.isArray(p2.days)) {
        const w2 = checkWeekSchedule(p2, checkOpts);
        if (w2.length <= warnings.length) {
          parsed = p2;
          aiResult = retry;
          warnings = w2;
        }
      }
    } catch (err) {
      console.warn("[week-schedule] Korrekturdurchgang fehlgeschlagen:", err);
    }
  }

  // Tagesplanung: Uhrzeiten waehlt der User selbst — erfundene Zeiten verwerfen.
  for (const day of parsed.days) {
    for (const s of (day.sessions ?? []) as unknown as Array<Record<string, unknown>>) {
      delete s.start;
      delete s.end;
    }
  }

  await prisma.weeklyPlan.upsert({
    where: { userId_weekStart: { userId, weekStart: planMonday } },
    update: {
      provider: aiResult.provider, model: aiResult.model, generatedAt: now,
      weekOverview: parsed.weekFocus, schedule: null, watchouts: null,
      proposedSlots: parsed as unknown as object,
      rawResponse: aiResult.text, errorMessage: warnings.length ? `Regelhinweise: ${warnings.join(" | ")}` : null,
      status: "draft",
    },
    create: {
      userId, weekStart: planMonday,
      provider: aiResult.provider, model: aiResult.model,
      weekOverview: parsed.weekFocus,
      proposedSlots: parsed as unknown as object,
      rawResponse: aiResult.text, status: "draft",
    },
  });

  const base = {
    ok: true as const,
    weekStart: weekStartKey,
    provider: aiResult.provider,
    model: aiResult.model,
    plan: parsed,
    warnings,
  };
  if (!opts.apply) return { ...base, applied: false };
  const applyResult = await applyWeekPlanForUser(userId, weekStartKey);
  if ("error" in applyResult) return { ...base, applied: false, applyError: applyResult.error };
  return { ...base, applied: true, applyResult };
}
