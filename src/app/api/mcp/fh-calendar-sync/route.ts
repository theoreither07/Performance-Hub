import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { checkMcpAuth } from "@/lib/api/mcp-auth";
import { syncFhCalendar } from "@/lib/fh/calendar-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/mcp/fh-calendar-sync — Stundenplan -> Google-Kalender abgleichen.
 * Bearer MCP_API_TOKEN. Wird stuendlich vom PC (run-garmin-sync.ps1) aufgerufen;
 * mit JSON { ics } wird stattdessen der Inhalt einer .ics-Datei abgeglichen.
 */
export async function POST(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const user = await prisma.user.findUnique({ where: { email: process.env.PRIMARY_EMAIL ?? "" } });
  if (!user) return NextResponse.json({ error: "Primary user not found" }, { status: 500 });
  // Optional { ics }: Inhalt einer .ics-Datei (CIS-Export) statt des gespeicherten Links
  const body = (await req.json().catch(() => null)) as { ics?: unknown } | null;
  if (typeof body?.ics === "string") {
    return NextResponse.json(await syncFhCalendar(user.id, { icsText: body.ics }));
  }
  const cal = await prisma.fhCalendar.findUnique({ where: { userId: user.id }, select: { icalUrl: true } });
  if (!cal?.icalUrl) return NextResponse.json({ ok: true, skipped: "kein CIS-Kalender-Link hinterlegt" });
  return NextResponse.json(await syncFhCalendar(user.id));
}
