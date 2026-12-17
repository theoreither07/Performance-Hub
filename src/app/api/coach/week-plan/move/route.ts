/**
 * POST /api/coach/week-plan/move — eine geplante Session innerhalb ihres Tages
 * zeitlich verschieben (Drag im Wochenplaner, z.B. 17:00 → 12:00).
 *
 * Body: { weekStart: "yyyy-MM-dd", date: "yyyy-MM-dd", sessionIndex: number, newStart: "HH:mm" }
 *
 * Aktualisiert proposedSlots im WeeklyPlan (Dauer bleibt erhalten). Ist der Plan
 * bereits "applied", wird zusaetzlich das zugehoerige coach_managed-Event im
 * Google-Kalender per PATCH mitverschoben (Match: Titel + alte Startzeit).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import {
  getAccessToken,
  calendarEventsList,
  calendarEventPatch,
} from "@/lib/api/google-fetch";

export const dynamic = "force-dynamic";

const schema = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sessionIndex: z.number().int().min(0),
  newStart: z.string().regex(/^\d{2}:\d{2}$/),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), // Ziel-Tag (Drag auf anderen Tag)
});

const DOW_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const hmToMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const minToHm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

interface SessionSlot {
  start: string; end: string; type: string; title: string;
  [k: string]: unknown;
}
interface DaySlot { date: string; dow?: string; sessions?: SessionSlot[]; [k: string]: unknown }
interface PlanSlots {
  days?: DaySlot[];
  [k: string]: unknown;
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const body = schema.parse(await req.json());

  const planMonday = new Date(body.weekStart + "T12:00:00Z");
  const plan = await prisma.weeklyPlan.findUnique({
    where: { userId_weekStart: { userId: user.id, weekStart: planMonday } },
  });
  const proposed = plan?.proposedSlots as PlanSlots | null;
  if (!plan || !proposed || !Array.isArray(proposed.days)) {
    return NextResponse.json({ error: "Kein Plan fuer diese Woche gefunden." }, { status: 404 });
  }

  const day = proposed.days.find((d) => d.date === body.date);
  const session = day?.sessions?.[body.sessionIndex];
  if (!day || !session) {
    return NextResponse.json({ error: "Session nicht gefunden." }, { status: 404 });
  }
  if (session.type === "rest") {
    return NextResponse.json({ error: "Ruhetage haben keine Zeit." }, { status: 400 });
  }

  const oldStart = session.start;
  const durationMin = Math.max(15, hmToMin(session.end) - hmToMin(session.start) || 60);
  const newStartMin = hmToMin(body.newStart);
  const newEndMin = newStartMin + durationMin;
  if (newStartMin < 4 * 60 || newEndMin > 23 * 60 + 45) {
    return NextResponse.json({ error: "Zielzeit ausserhalb des planbaren Fensters (04:00-23:45)." }, { status: 400 });
  }

  session.start = body.newStart;
  session.end = minToHm(newEndMin);

  // Ziel-Tag: wenn toDate gesetzt und verschieden → Session in den anderen Tag umhaengen.
  const targetDate = body.toDate && body.toDate !== body.date ? body.toDate : body.date;
  if (targetDate !== body.date) {
    day.sessions!.splice(body.sessionIndex, 1);
    let target = proposed.days.find((d) => d.date === targetDate);
    if (!target) {
      const dowIdx = (new Date(targetDate + "T12:00:00Z").getUTCDay() + 6) % 7;
      target = { date: targetDate, dow: DOW_DE[dowIdx], sessions: [] };
      proposed.days.push(target);
      proposed.days.sort((a, b) => (a.date < b.date ? -1 : 1));
    }
    target.sessions = target.sessions ?? [];
    target.sessions.push(session);
  }

  await prisma.weeklyPlan.update({
    where: { id: plan.id },
    data: { proposedSlots: proposed as unknown as object },
  });

  // Bereits im Kalender? Dann Event mitverschieben.
  let calendarMoved = false;
  const warnings: string[] = [];
  if (plan.status === "applied") {
    try {
      const acc = await prisma.googleAccount.findFirst({ where: { userId: user.id, kind: "PRIVATE", refreshToken: { not: "" } } });
      if (!acc?.refreshToken) throw new Error("privater Google-Account nicht verbunden");
      const accessToken = await getAccessToken(acc.refreshToken);
      const list = await calendarEventsList(accessToken, "primary", {
        timeMin: new Date(body.date + "T00:00:00Z").toISOString(),
        timeMax: new Date(body.date + "T23:59:59Z").toISOString(),
        privateExtendedProperty: "coach_managed=true",
        singleEvents: true,
        maxResults: 50,
      });
      const items = (list.items ?? []) as Array<{
        id?: string; summary?: string; start?: { dateTime?: string };
      }>;
      const candidates = items.filter((ev) => ev.summary === `[Coach] ${session.title}`);
      const match =
        candidates.find((ev) => (ev.start?.dateTime ?? "").slice(11, 16) === oldStart) ??
        (candidates.length === 1 ? candidates[0] : undefined);
      if (!match?.id) {
        warnings.push("Kalender-Event nicht eindeutig gefunden — Plan aktualisiert, Termin bitte manuell verschieben oder erneut uebertragen.");
      } else {
        const tz = process.env.TZ || "Europe/Vienna";
        // Auf das (evtl. neue) Ziel-Datum patchen — deckt Tageswechsel mit ab.
        await calendarEventPatch(accessToken, "primary", match.id, {
          start: { dateTime: `${targetDate}T${session.start}:00`, timeZone: tz },
          end: { dateTime: `${targetDate}T${session.end}:00`, timeZone: tz },
        });
        calendarMoved = true;
      }
    } catch (err) {
      warnings.push(`Kalender-Verschiebung fehlgeschlagen: ${(err as Error).message}`);
    }
  }

  return NextResponse.json({
    ok: true,
    date: targetDate,
    start: session.start,
    end: session.end,
    calendarMoved,
    warnings,
  });
}
