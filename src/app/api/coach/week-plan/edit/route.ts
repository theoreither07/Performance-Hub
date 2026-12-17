/**
 * POST /api/coach/week-plan/edit — eine geplante Session bearbeiten
 * (Titel, Startzeit, Dauer). Body:
 *   { weekStart, date, sessionIndex, title?, start? "HH:mm", durationMin? }
 * Aktualisiert proposedSlots; bei applied-Plan wird das coach_managed-Event
 * (Titel + neue Zeit + Beschreibung) im Google-Kalender gepatcht.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { calendarEventPatch } from "@/lib/api/google-fetch";
import {
  getPrimaryAccessToken,
  findCoachEventId,
  buildSessionDescription,
  type CalSession,
} from "@/lib/coach/week-plan-calendar";

export const dynamic = "force-dynamic";

const schema = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sessionIndex: z.number().int().min(0),
  title: z.string().min(1).max(120).optional(),
  start: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  durationMin: z.number().int().min(5).max(360).optional(),
});

const hmToMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const minToHm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

interface SessionSlot extends CalSession { [k: string]: unknown }
interface PlanSlots { days?: Array<{ date: string; sessions?: SessionSlot[] }>; [k: string]: unknown }

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const body = schema.parse(await req.json());

  const planMonday = new Date(body.weekStart + "T12:00:00Z");
  const plan = await prisma.weeklyPlan.findUnique({
    where: { userId_weekStart: { userId: user.id, weekStart: planMonday } },
  });
  const proposed = plan?.proposedSlots as PlanSlots | null;
  const day = proposed?.days?.find((d) => d.date === body.date);
  const session = day?.sessions?.[body.sessionIndex];
  if (!plan || !proposed || !day || !session) {
    return NextResponse.json({ error: "Session nicht gefunden." }, { status: 404 });
  }

  const oldTitle = session.title;
  const oldStart = session.start;

  if (body.title) session.title = body.title;

  const curDur = Math.max(15, hmToMin(session.end) - hmToMin(session.start) || 60);
  const newStartMin = body.start ? hmToMin(body.start) : hmToMin(session.start);
  const dur = body.durationMin ?? curDur;
  const newEndMin = newStartMin + dur;
  if (newStartMin < 4 * 60 || newEndMin > 23 * 60 + 45) {
    return NextResponse.json({ error: "Zeit ausserhalb des planbaren Fensters (04:00-23:45)." }, { status: 400 });
  }
  session.start = minToHm(newStartMin);
  session.end = minToHm(newEndMin);

  await prisma.weeklyPlan.update({
    where: { id: plan.id },
    data: { proposedSlots: proposed as unknown as object },
  });

  let calendarUpdated = false;
  const warnings: string[] = [];
  if (plan.status === "applied") {
    try {
      const token = await getPrimaryAccessToken(user.id);
      const eventId = await findCoachEventId(token, body.date, oldTitle, oldStart);
      if (!eventId) {
        warnings.push("Kalender-Event nicht eindeutig gefunden — Plan aktualisiert, Termin ggf. erneut uebertragen.");
      } else {
        const tz = process.env.TZ || "Europe/Vienna";
        await calendarEventPatch(token, "primary", eventId, {
          summary: `[Coach] ${session.title}`,
          description: buildSessionDescription(session),
          start: { dateTime: `${body.date}T${session.start}:00`, timeZone: tz },
          end: { dateTime: `${body.date}T${session.end}:00`, timeZone: tz },
        });
        calendarUpdated = true;
      }
    } catch (err) {
      warnings.push(`Kalender-Update fehlgeschlagen: ${(err as Error).message}`);
    }
  }

  return NextResponse.json({ ok: true, start: session.start, end: session.end, title: session.title, calendarUpdated, warnings });
}
