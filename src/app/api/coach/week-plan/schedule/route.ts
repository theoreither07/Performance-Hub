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
import { addDays, format, startOfDay, startOfWeek, subDays } from "date-fns";
import { fetchEventsForRange } from "@/lib/api/google-calendar";
import { completeWithAnthropicFirst } from "@/lib/ai/client";
import { parseWeekDraftResponse } from "@/lib/ai/week-plan-draft-prompt";
import {
  buildWeekScheduleSystemPrompt,
  buildWeekScheduleUserPrompt,
  type WeekScheduleCtx,
} from "@/lib/ai/week-schedule-prompt";
import { applyWeekPlanForUser } from "@/lib/coach/week-plan-apply";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DOW_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

const schema = z.object({
  trainings: z.string().min(5).max(4000),
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  apply: z.boolean().optional(),
});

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

    // Kalender + Profil + Langfristziele + letzte 7 Tage parallel laden
    const [profile, longTermGoals, recentWorkouts, recentStrength] = await Promise.all([
      prisma.trainingProfile.findUnique({ where: { userId: user.id } }),
      prisma.longTermGoal.findMany({
        where: { userId: user.id, active: true },
        select: { name: true, targetDate: true },
        orderBy: { targetDate: "asc" },
      }),
      prisma.workoutSession.findMany({
        where: { date: { gte: startOfDay(subDays(now, 7)) } },
        select: { date: true, type: true, name: true },
        orderBy: { date: "asc" },
      }),
      prisma.strengthSet.findMany({
        where: { date: { gte: startOfDay(subDays(now, 7)) } },
        select: { date: true, exercise: true },
        orderBy: { date: "asc" },
      }),
    ]);

    let days: WeekScheduleCtx["days"] = [];
    try {
      const events = await fetchEventsForRange(planMonday, addDays(planMonday, 7));
      const byDate: Record<string, typeof events> = {};
      for (const e of events) (byDate[e.start.slice(0, 10)] ??= []).push(e);
      days = Array.from({ length: 7 }, (_, i) => {
        const key = format(addDays(planMonday, i), "yyyy-MM-dd");
        return {
          date: key,
          dow: DOW_DE[i],
          events: (byDate[key] ?? []).map((e) => ({
            title: e.title, start: e.start, end: e.end, allDay: e.allDay,
          })),
        };
      });
    } catch {
      days = Array.from({ length: 7 }, (_, i) => ({
        date: format(addDays(planMonday, i), "yyyy-MM-dd"),
        dow: DOW_DE[i],
        events: [],
      }));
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
      slotPrefs: (profile?.weeklySlotPrefs as Record<string, unknown> | null) ?? null,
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
      longTermGoals: longTermGoals.map((g) => ({
        name: g.name,
        targetDate: g.targetDate ? format(g.targetDate, "yyyy-MM-dd") : null,
      })),
      recentWorkouts: recentWorkouts.map((w) => ({
        date: w.date.toISOString().slice(0, 10), type: w.type, name: w.name,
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
