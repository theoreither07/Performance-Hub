/**
 * POST /api/coach/week-plan/add — eine Session per Klick im Grid anlegen.
 * Body: { weekStart, date, start "HH:mm", durationMin, title, type?, distanceKm?, zone? }
 *
 * Legt bei Bedarf einen (manuellen) WeeklyPlan fuer die Woche an und haengt die
 * Session an den passenden Tag. Bei bereits appliziertem Plan wird zusaetzlich
 * ein coach_managed-Event in den Google-Kalender geschrieben.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { calendarEventInsert } from "@/lib/api/google-fetch";
import {
  getPrimaryAccessToken,
  buildSessionDescription,
  sessionColorId,
  type CalSession,
} from "@/lib/coach/week-plan-calendar";

export const dynamic = "force-dynamic";

const DOW_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

const schema = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  durationMin: z.number().int().min(5).max(360),
  title: z.string().min(1).max(120),
  type: z.enum(["strength", "cardio", "long_cardio", "mobility"]).optional(),
  distanceKm: z.number().positive().max(500).optional(),
  zone: z.string().max(20).optional(),
});

const hmToMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const minToHm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

interface SessionSlot extends CalSession { conflicts: string[]; [k: string]: unknown }
interface DaySlot { date: string; dow: string; dayFocus?: string; sessions?: SessionSlot[] }
interface PlanSlots { weekFocus?: string; days: DaySlot[]; [k: string]: unknown }

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const body = schema.parse(await req.json());

  const startMin = hmToMin(body.start);
  const endMin = startMin + body.durationMin;
  if (startMin < 4 * 60 || endMin > 23 * 60 + 45) {
    return NextResponse.json({ error: "Zeit ausserhalb des planbaren Fensters (04:00-23:45)." }, { status: 400 });
  }

  const planMonday = new Date(body.weekStart + "T12:00:00Z");
  const existing = await prisma.weeklyPlan.findUnique({
    where: { userId_weekStart: { userId: user.id, weekStart: planMonday } },
  });

  const proposed: PlanSlots =
    (existing?.proposedSlots as PlanSlots | null)?.days
      ? (existing!.proposedSlots as PlanSlots)
      : { weekFocus: "Manuell geplant", volumeAdjustPct: 0, weekReasoning: "", openQuestions: [], days: [] };

  let day = proposed.days.find((d) => d.date === body.date);
  if (!day) {
    const dowIdx = (new Date(body.date + "T12:00:00Z").getUTCDay() + 6) % 7;
    day = { date: body.date, dow: DOW_DE[dowIdx], dayFocus: "", sessions: [] };
    proposed.days.push(day);
    proposed.days.sort((a, b) => (a.date < b.date ? -1 : 1));
  }
  day.sessions = day.sessions ?? [];

  const type = body.type ?? "cardio";
  const session: SessionSlot = {
    start: body.start,
    end: minToHm(endMin),
    type,
    title: body.title,
    reasoning: "Manuell hinzugefuegt",
    conflicts: [],
    ...(type === "strength" ? {} : {
      cardio: {
        subType: type === "long_cardio" ? "long" : "run",
        ...(body.distanceKm ? { distanceKm: body.distanceKm } : {}),
        durationMin: body.durationMin,
        ...(body.zone ? { zone: body.zone } : {}),
      },
    }),
  };
  day.sessions.push(session);
  day.sessions.sort((a, b) => hmToMin(a.start) - hmToMin(b.start));
  const sessionIndex = day.sessions.findIndex((s) => s === session);

  const saved = await prisma.weeklyPlan.upsert({
    where: { userId_weekStart: { userId: user.id, weekStart: planMonday } },
    update: { proposedSlots: proposed as unknown as object },
    create: {
      userId: user.id,
      weekStart: planMonday,
      provider: "manual",
      model: "manual",
      weekOverview: proposed.weekFocus ?? "Manuell geplant",
      proposedSlots: proposed as unknown as object,
      status: "draft",
    },
  });

  let calendarAdded = false;
  const warnings: string[] = [];
  if (saved.status === "applied") {
    try {
      const token = await getPrimaryAccessToken(user.id);
      const tz = process.env.TZ || "Europe/Vienna";
      await calendarEventInsert(token, "primary", {
        summary: `[Coach] ${session.title}`,
        description: buildSessionDescription(session),
        start: { dateTime: `${body.date}T${session.start}:00`, timeZone: tz },
        end: { dateTime: `${body.date}T${session.end}:00`, timeZone: tz },
        extendedProperties: { private: { coach_managed: "true", plan_id: saved.id, session_type: type } },
        colorId: sessionColorId(type),
        reminders: { useDefault: true },
      });
      calendarAdded = true;
    } catch (err) {
      warnings.push(`Kalender-Eintrag fehlgeschlagen: ${(err as Error).message}`);
    }
  }

  return NextResponse.json({
    ok: true,
    date: body.date,
    sessionIndex,
    start: session.start,
    end: session.end,
    applied: saved.status === "applied",
    calendarAdded,
    warnings,
  });
}
