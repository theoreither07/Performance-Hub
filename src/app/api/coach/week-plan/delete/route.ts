/**
 * POST /api/coach/week-plan/delete — eine geplante Session loeschen.
 * Body: { weekStart, date, sessionIndex }
 * Entfernt sie aus proposedSlots; bei applied-Plan wird das coach_managed-Event
 * im Google-Kalender geloescht.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { calendarEventDelete } from "@/lib/api/google-fetch";
import { getPrimaryAccessToken, findCoachEventId } from "@/lib/coach/week-plan-calendar";

export const dynamic = "force-dynamic";

const schema = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sessionIndex: z.number().int().min(0),
});

interface SessionSlot { start: string; end: string; type: string; title: string; [k: string]: unknown }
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
  if (!plan || !proposed || !day || !session || !day.sessions) {
    return NextResponse.json({ error: "Session nicht gefunden." }, { status: 404 });
  }

  const { title, start } = session;
  day.sessions.splice(body.sessionIndex, 1);

  await prisma.weeklyPlan.update({
    where: { id: plan.id },
    data: { proposedSlots: proposed as unknown as object },
  });

  let calendarDeleted = false;
  const warnings: string[] = [];
  if (plan.status === "applied") {
    try {
      const token = await getPrimaryAccessToken(user.id);
      const eventId = await findCoachEventId(token, body.date, title, start);
      if (!eventId) {
        warnings.push("Kalender-Event nicht gefunden — evtl. schon geloescht.");
      } else {
        await calendarEventDelete(token, "primary", eventId);
        calendarDeleted = true;
      }
    } catch (err) {
      warnings.push(`Kalender-Loeschung fehlgeschlagen: ${(err as Error).message}`);
    }
  }

  return NextResponse.json({ ok: true, calendarDeleted, warnings });
}
