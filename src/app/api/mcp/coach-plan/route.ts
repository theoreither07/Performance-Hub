/**
 * Claude als Coach (ueber das Claude-Abo, nicht die API):
 *
 * GET  /api/mcp/coach-plan?weekStart=yyyy-MM-dd
 *   Liefert dieselben Regeln + Fakten, die der Tagesplaner bekommt (feste Struktur,
 *   A/B-Intensitaet, FH-Tage, Pruefungen, Krankheitsverlauf, Erholung, letzte 14 Tage)
 *   und den aktuellen Plan der Woche.
 *
 * POST /api/mcp/coach-plan
 *   Body: { weekStart, plan: WeekDraftPlan (+ optional days[].coachNote), apply? (Default true), force? }
 *   Prueft die harten Regeln (checkWeekSchedule); bei Verstoss 422 mit warnings,
 *   ausser force=true. Speichert als WeeklyPlan (provider "claude"), optional in den Kalender.
 *   days[].coachNote = Tagesempfehlung, wird unter "Training heute" angezeigt.
 *
 * Auth: Bearer MCP_API_TOKEN.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { checkMcpAuth } from "@/lib/api/mcp-auth";
import { buildWeekScheduleSystemPrompt, buildWeekScheduleUserPrompt } from "@/lib/ai/week-schedule-prompt";
import { buildWeekScheduleContext } from "@/lib/coach/week-schedule";
import { checkWeekSchedule } from "@/lib/coach/week-schedule-check";
import { applyWeekPlanForUser } from "@/lib/coach/week-plan-apply";
import type { WeekDraftPlan } from "@/lib/ai/week-plan-draft-prompt";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function primaryUserId(): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { email: process.env.PRIMARY_EMAIL ?? "" }, select: { id: true } });
  return u?.id ?? null;
}

export async function GET(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const userId = await primaryUserId();
  if (!userId) return NextResponse.json({ error: "user not found" }, { status: 404 });

  const weekStart = new URL(req.url).searchParams.get("weekStart") ?? undefined;
  if (weekStart && !DATE_RE.test(weekStart)) return NextResponse.json({ error: "weekStart yyyy-MM-dd" }, { status: 400 });

  const { ctx, planMonday, weekStartKey, todayKey, intensityVariant, compliance } = await buildWeekScheduleContext(userId, { weekStart });
  const existing = await prisma.weeklyPlan.findUnique({
    where: { userId_weekStart: { userId, weekStart: planMonday } },
    select: { proposedSlots: true, status: true, provider: true, generatedAt: true },
  });

  return NextResponse.json({
    weekStart: weekStartKey,
    weekEnd: ctx.weekEnd,
    today: todayKey,
    intensityVariant,
    sickness: ctx.sickness ?? null,
    // Plan gegen Ist (Woche bisher): Status je Einheit (done/partial/moved/missed/open/upcoming/na)
    compliance,
    rules: buildWeekScheduleSystemPrompt(),
    facts: buildWeekScheduleUserPrompt(ctx),
    currentPlan: existing?.proposedSlots ?? null,
    currentPlanMeta: existing
      ? { status: existing.status, provider: existing.provider, generatedAt: existing.generatedAt }
      : null,
  });
}

const sessionSchema = z.object({
  type: z.string(),
  title: z.string(),
  intensityStrength: z.number().min(0).max(10).default(0),
  intensityCardio: z.number().min(0).max(10).default(0),
  hard: z.boolean().optional(),
  heavyLegs: z.boolean().optional(),
  exercises: z.array(z.object({
    name: z.string(), sets: z.number(), reps: z.string(),
    intensity: z.string().nullable().optional(), notes: z.string().nullable().optional(),
  })).nullable().optional(),
  cardio: z.object({
    subType: z.string().optional(), distanceKm: z.number().optional(), durationMin: z.number().optional(),
    zone: z.string().optional(), hrTarget: z.number().optional(),
  }).nullable().optional(),
  reasoning: z.string().default(""),
  conflicts: z.array(z.string()).default([]),
}).passthrough();

const bodySchema = z.object({
  weekStart: z.string().regex(DATE_RE),
  apply: z.boolean().optional(), // Default true: auch Google-Kalender
  force: z.boolean().optional(),
  plan: z.object({
    weekFocus: z.string(),
    volumeAdjustPct: z.number().default(0),
    weekReasoning: z.string(),
    openQuestions: z.array(z.string()).default([]),
    days: z.array(z.object({
      date: z.string().regex(DATE_RE),
      dow: z.string(),
      dayFocus: z.string().default(""),
      coachNote: z.string().max(1500).optional(),
      sessions: z.array(sessionSchema),
    })).length(7),
  }),
});

export async function POST(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const userId = await primaryUserId();
  if (!userId) return NextResponse.json({ error: "user not found" }, { status: 404 });

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: "invalid body", details: err instanceof z.ZodError ? err.issues : String(err) }, { status: 400 });
  }

  const { ctx, planMonday, weekStartKey, todayKey, intensityVariant } = await buildWeekScheduleContext(userId, { weekStart: body.weekStart });
  const dates = new Set(Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${weekStartKey}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  }));
  const wrong = body.plan.days.filter((d) => !dates.has(d.date)).map((d) => d.date);
  if (wrong.length) {
    return NextResponse.json({ error: `Tage passen nicht zur Woche ${weekStartKey}: ${wrong.join(", ")}` }, { status: 400 });
  }

  const plan = body.plan as unknown as WeekDraftPlan;
  // Tagesplanung: keine Uhrzeiten speichern
  for (const day of plan.days) {
    for (const s of (day.sessions ?? []) as unknown as Array<Record<string, unknown>>) {
      delete s.start;
      delete s.end;
    }
  }

  // Intensive Einheiten nur Pflicht, wenn die ganze Woche planbar ist und keine Krankheit vorliegt
  const warnings = checkWeekSchedule(plan, {
    today: todayKey,
    requireIntensity: intensityVariant !== null && weekStartKey >= todayKey && !ctx.sickness,
  });
  if (warnings.length && !body.force) {
    return NextResponse.json({ ok: false, warnings, hint: "Plan korrigieren oder bewusst mit force: true speichern." }, { status: 422 });
  }

  const now = new Date();
  await prisma.weeklyPlan.upsert({
    where: { userId_weekStart: { userId, weekStart: planMonday } },
    update: {
      provider: "claude", model: "claude-abo", generatedAt: now,
      weekOverview: plan.weekFocus, schedule: null, watchouts: null,
      proposedSlots: plan as unknown as object, rawResponse: null,
      errorMessage: warnings.length ? `Regelhinweise (bewusst gespeichert): ${warnings.join(" | ")}` : null,
      status: "draft",
    },
    create: {
      userId, weekStart: planMonday, provider: "claude", model: "claude-abo",
      weekOverview: plan.weekFocus, proposedSlots: plan as unknown as object, status: "draft",
    },
  });

  // Standard: auch in den Google-Kalender (nur eigene [Coach]-Eintraege werden ersetzt,
  // Termine des Users bleiben unangetastet). apply:false = nur Dashboard.
  if (body.apply === false) return NextResponse.json({ ok: true, weekStart: weekStartKey, warnings, applied: false });
  const r = await applyWeekPlanForUser(userId, weekStartKey, { replaceUserTrainings: false });
  if ("error" in r) return NextResponse.json({ ok: true, weekStart: weekStartKey, warnings, applied: false, applyError: r.error });
  return NextResponse.json({ ok: true, weekStart: weekStartKey, warnings, applied: true, applyResult: r });
}
