/**
 * Stundenplan -> Google-Kalender (FH-Seite, Session-Auth).
 *   GET  — Status: Link hinterlegt? (nur Host, nie der Link selbst) + letzter Abgleich
 *   PUT  — { icalUrl: string | null } speichern (null = Abgleich ausschalten), danach abgleichen
 *   POST — jetzt abgleichen ({ ics } = Inhalt einer hochgeladenen .ics-Datei statt Link)
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { normalizeIcalUrl, syncFhCalendar } from "@/lib/fh/calendar-sync";

export const dynamic = "force-dynamic";
// Erster Abgleich legt ggf. ein ganzes Semester an
export const maxDuration = 60;

async function status(userId: string) {
  const c = await prisma.fhCalendar.findUnique({ where: { userId } });
  let host: string | null = null;
  try { host = c?.icalUrl ? new URL(c.icalUrl).host : null; } catch { host = null; }
  return { connected: Boolean(c?.icalUrl), host, lastSync: c?.lastSync ?? null };
}

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json(await status(user.id));
}

const putSchema = z.object({ icalUrl: z.string().max(2000).nullable() });

export async function PUT(req: Request) {
  const user = await getCurrentUser();
  const parsed = putSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });

  if (parsed.data.icalUrl === null) {
    // Ausschalten: Link vergessen. Bereits eingetragene Termine bleiben im Kalender.
    await prisma.fhCalendar.upsert({
      where: { userId: user.id },
      update: { icalUrl: null },
      create: { userId: user.id },
    });
    return NextResponse.json(await status(user.id));
  }

  const url = normalizeIcalUrl(parsed.data.icalUrl);
  if (!url) return NextResponse.json({ error: "Das ist kein gültiger Link (http, https oder webcal)." }, { status: 400 });
  await prisma.fhCalendar.upsert({
    where: { userId: user.id },
    update: { icalUrl: url },
    create: { userId: user.id, icalUrl: url },
  });
  const result = await syncFhCalendar(user.id);
  return NextResponse.json({ ...(await status(user.id)), result });
}

const postSchema = z.object({ ics: z.string().max(4_000_000).optional() }).nullable();

/** Jetzt abgleichen — mit gespeichertem Link oder, mit { ics }, aus einer hochgeladenen Datei. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Datei zu groß oder ungültig." }, { status: 400 });
  const result = await syncFhCalendar(user.id, { icsText: parsed.data?.ics });
  return NextResponse.json({ ...(await status(user.id)), result });
}
