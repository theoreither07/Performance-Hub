/**
 * POST /api/coach/week-plan/schedule — "Meine Trainings einplanen".
 *
 * Body: { trainings: string, weekStart?: "yyyy-MM-dd", apply?: boolean (default true) }
 *
 * Der User listet frei seine Einheiten der Woche; die KI verteilt sie nach
 * sportwissenschaftlichen Basisregeln (48h pro Muskelgruppe, harte Einheiten
 * separieren, Interferenz vermeiden, Kalender respektieren) und das Ergebnis
 * wird als WeeklyPlan-Draft gespeichert und (default) direkt via
 * applyWeekPlanForUser in den Google-Kalender geschrieben.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { addDays, differenceInCalendarDays, format, startOfDay, startOfWeek, subDays } from "date-fns";
import { fetchEventsForRange } from "@/lib/api/google-calendar";
import { completeWithAnthropicFirst } from "@/lib/ai/client";
import { parseWeekDraftResponse } from "@/lib/ai/week-plan-draft-prompt";
import {
  buildWeekScheduleSystemPrompt,
  buildWeekScheduleUserPrompt,
  phaseFor,
  type WeekScheduleCtx,
} from "@/lib/ai/week-schedule-prompt";
import { applyWeekPlanForUser } from "@/lib/coach/week-plan-apply";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DOW_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

const schema = z.object({
  // optional: leer = der Coach stellt die Woche selbst aus Zielen/Phase zusammen
  trainings: z.string().max(4000).default(""),
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  apply: z.boolean().optional(),
  // Heimweg FH -> zuhause (min); wird im Profil gespeichert. null = unbekannt
  commuteMinutes: z.number().int().min(0).max(300).nullable().optional(),
});

const EXAM_RE = /pr[üu]fung|klausur|\btest\b|exam/i;

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    const body = schema.parse(await req.json());
    const apply = body.apply ?? true;
    const now = new Date();
    const todayKey = format(now, "yyyy-MM-dd");

    // Ziel-Woche: default AKTUELLE Woche ("Trainings die diese Woche anstehen").
    const mondayLocal = body.weekStart
      ? startOfWeek(new Date(body.weekStart + "T12:00:00"), { weekStartsOn: 1 })
      : startOfWeek(now, { weekStartsOn: 1 });
    // UTC-noon fuer @db.Date (TZ-Konvention wie week-plan/draft)
    const planMonday = new Date(Date.UTC(mondayLocal.getFullYear(), mondayLocal.getMonth(), mondayLocal.getDate(), 12, 0, 0));
    const weekStartKey = format(planMonday, "yyyy-MM-dd");
    const weekEndKey = format(addDays(planMonday, 6), "yyyy-MM-dd");

    // Heimweg speichern, wenn mitgeschickt (vom User angegeben, nie geschaetzt)
    if (body.commuteMinutes !== undefined) {
      await prisma.trainingProfile.upsert({
        where: { userId: user.id },
        update: { commuteMinutes: body.commuteMinutes },
        create: { userId: user.id, commuteMinutes: body.commuteMinutes },
      });
    }

    const weekEndExclusive = addDays(planMonday, 7);
    // Profil, Rennen, Ziele, Pruefungen, Erholung, Training der letzten 14 Tage parallel laden
    const [profile, longTermGoals, recentWorkouts, recentStrength, privateGoals, deadlines, metrics] = await Promise.all([
      prisma.trainingProfile.findUnique({ where: { userId: user.id } }),
      prisma.longTermGoal.findMany({
        where: { userId: user.id, active: true },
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
        where: { userId: user.id, area: "PRIVATE", doneAt: null },
        select: { id: true, parentId: true, title: true, targetDate: true, description: true },
      }),
      prisma.fhDeadline.findMany({
        where: { userId: user.id, due: { gte: subDays(planMonday, 1), lt: addDays(weekEndExclusive, 1) } },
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
    ]);

    // Kalender: FH-Lehrveranstaltungen (CIS-Abgleich) getrennt von sonstigen Terminen
    let days: WeekScheduleCtx["days"] = [];
    const examsFromCal: { date: string; title: string }[] = [];
    try {
      const events = await fetchEventsForRange(planMonday, weekEndExclusive);
      const byDate: Record<string, typeof events> = {};
      for (const e of events) (byDate[e.start.slice(0, 10)] ??= []).push(e);
      days = Array.from({ length: 7 }, (_, i) => {
        const key = format(addDays(planMonday, i), "yyyy-MM-dd");
        // Ohne eigene Coach-Eintraege und ohne Reclaim-Gewohnheits-Platzhalter ("Exercise" 16-18 Uhr),
        // die sind keine echten Termine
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

    // Pruefungen: FH-Fristen der Woche (inkl. Montag danach) + EXAM-Termine aus dem CIS-Kalender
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

    // Private Ziele: nur Blaetter (keine Sammel-Knoten wie "Sport"/"Gym")
    const parents = new Set(privateGoals.map((g) => g.parentId).filter(Boolean));
    const leafGoals = privateGoals.filter((g) => !parents.has(g.id));

    // Erholung je Tag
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
      trainingsText: body.trainings,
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
    };

    const aiResult = await completeWithAnthropicFirst(
      [
        { role: "system", content: buildWeekScheduleSystemPrompt() },
        { role: "user", content: buildWeekScheduleUserPrompt(ctx) },
      ],
      6000,
    );

    const parsed = parseWeekDraftResponse(aiResult.text);
    if (!parsed || !Array.isArray(parsed.days)) {
      return NextResponse.json(
        { error: "Einplanungs-Antwort war kein gueltiges JSON — bitte erneut versuchen." },
        { status: 502 },
      );
    }

    // Tagesplanung: Uhrzeiten waehlt der User selbst. Falls das Modell trotzdem welche
    // liefert, verwerfen — keine erfundenen Zeiten im Plan oder im Kalender.
    for (const day of parsed.days) {
      for (const s of (day.sessions ?? []) as unknown as Array<Record<string, unknown>>) {
        delete s.start;
        delete s.end;
      }
    }

    await prisma.weeklyPlan.upsert({
      where: { userId_weekStart: { userId: user.id, weekStart: planMonday } },
      update: {
        provider: aiResult.provider, model: aiResult.model, generatedAt: now,
        weekOverview: parsed.weekFocus, schedule: null, watchouts: null,
        proposedSlots: parsed as unknown as object,
        rawResponse: aiResult.text, errorMessage: null, status: "draft",
      },
      create: {
        userId: user.id, weekStart: planMonday,
        provider: aiResult.provider, model: aiResult.model,
        weekOverview: parsed.weekFocus,
        proposedSlots: parsed as unknown as object,
        rawResponse: aiResult.text, status: "draft",
      },
    });

    let applyResult: Awaited<ReturnType<typeof applyWeekPlanForUser>> | null = null;
    if (apply) {
      applyResult = await applyWeekPlanForUser(user.id, weekStartKey);
      if ("error" in applyResult) {
        // Plan ist gespeichert — Kalender-Schreibung separat fehlgeschlagen.
        return NextResponse.json(
          { ok: true, weekStart: weekStartKey, plan: parsed, applied: false, applyError: applyResult.error },
          { status: 200 },
        );
      }
    }

    return NextResponse.json({
      ok: true,
      weekStart: weekStartKey,
      provider: aiResult.provider,
      model: aiResult.model,
      plan: parsed,
      applied: apply && applyResult !== null && !("error" in applyResult),
      applyResult,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Einplanung fehlgeschlagen: ${msg}` }, { status: 500 });
  }
}
