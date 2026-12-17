import { NextResponse } from "next/server";
import { z } from "zod";
import { checkMcpAuth } from "@/lib/api/mcp-auth";
import { prisma } from "@/lib/db/prisma";
import { fetchEventsForRange } from "@/lib/api/google-calendar";
import { getAccessToken, calendarEventInsert } from "@/lib/api/google-fetch";
import { CATEGORY_META } from "@/lib/calendar/categories";
import { startOfDay, endOfDay, addDays } from "date-fns";

export const dynamic = "force-dynamic";

const TZ = process.env.TZ || "Europe/Vienna";

// GET /api/mcp/calendar?days=1   (1 = heute, 7 = naechste Woche)
export async function GET(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const { searchParams } = new URL(req.url);
  const days = Math.min(31, Math.max(1, Number(searchParams.get("days") ?? "1")));

  const from = startOfDay(new Date());
  const to = endOfDay(addDays(new Date(), days - 1));
  const events = await fetchEventsForRange(from, to);
  return NextResponse.json({ from: from.toISOString(), to: to.toISOString(), events });
}

// POST /api/mcp/calendar — Termin im privaten Google-Kalender anlegen.
// Entweder { date:"yyyy-MM-dd", start:"HH:mm", durationMin } ODER { startISO, endISO }.
const schema = z.object({
  title: z.string().min(1).max(300),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  start: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  durationMin: z.number().int().min(5).max(1440).optional(),
  startISO: z.string().datetime().optional(),
  endISO: z.string().datetime().optional(),
  category: z.enum(["training", "private", "work", "other"]).default("private"),
  location: z.string().max(300).optional(),
  description: z.string().max(2000).optional(),
});

const hmToMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const minToHm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export async function POST(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;

  let body: z.infer<typeof schema>;
  try {
    body = schema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: `Ungueltige Eingabe: ${(err as Error).message}` }, { status: 400 });
  }

  // Start/Ende bestimmen — entweder aus date+start+durationMin oder aus startISO/endISO.
  let start: { dateTime: string; timeZone: string };
  let end: { dateTime: string; timeZone: string };
  if (body.startISO && body.endISO) {
    start = { dateTime: body.startISO, timeZone: TZ };
    end = { dateTime: body.endISO, timeZone: TZ };
  } else if (body.date && body.start) {
    const dur = body.durationMin ?? 60;
    const endHm = minToHm(hmToMin(body.start) + dur);
    start = { dateTime: `${body.date}T${body.start}:00`, timeZone: TZ };
    end = { dateTime: `${body.date}T${endHm}:00`, timeZone: TZ };
  } else {
    return NextResponse.json(
      { error: "Zeit fehlt: entweder date+start (+durationMin) oder startISO+endISO angeben." },
      { status: 400 },
    );
  }

  // Privaten Google-Account (Source of Truth) mit gueltigem Token holen.
  const acc = await prisma.googleAccount.findFirst({
    where: { kind: "PRIVATE", refreshToken: { not: "" } },
  });
  if (!acc?.refreshToken) {
    return NextResponse.json({ error: "Kein verbundener privater Google-Kalender. In /settings verbinden." }, { status: 400 });
  }

  try {
    const token = await getAccessToken(acc.refreshToken);
    const created = await calendarEventInsert(token, "primary", {
      summary: body.title,
      description: body.description,
      location: body.location,
      start,
      end,
      extendedProperties: { private: { dashboard_created: "true", category: body.category } },
      colorId: CATEGORY_META[body.category].colorId,
      reminders: { useDefault: true },
    });
    return NextResponse.json({
      ok: true,
      id: created.id,
      title: body.title,
      start: start.dateTime,
      end: end.dateTime,
      category: body.category,
      calendar: acc.email,
    });
  } catch (err) {
    return NextResponse.json({ error: `Kalender-Eintrag fehlgeschlagen: ${(err as Error).message}` }, { status: 502 });
  }
}
