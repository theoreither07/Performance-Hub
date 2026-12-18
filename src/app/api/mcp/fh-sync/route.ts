import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { checkMcpAuth } from "@/lib/api/mcp-auth";
import { applyFhSync, fhSyncSchema, loadFh } from "@/lib/fh/sync";
import { syncFhCalendar } from "@/lib/fh/calendar-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function primaryUserId(): Promise<string> {
  const u = await prisma.user.findUnique({ where: { email: process.env.PRIMARY_EMAIL ?? "" } });
  if (!u) throw new Error("Primary user not found");
  return u.id;
}

/**
 * POST /api/mcp/fh-sync — Claude spiegelt nach dem Morgen-Briefing die Daten aus
 * "Startnummer & Semester" hierher. Bearer MCP_API_TOKEN. Alle Felder optional.
 */
export async function POST(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const parsed = fhSyncSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid", details: parsed.error.flatten() }, { status: 400 });
  }
  const userId = await primaryUserId();
  const result = await applyFhSync(userId, parsed.data);
  // Bei der Gelegenheit auch den Stundenplan in den Kalender abgleichen (falls eingerichtet)
  let calendar: { ok: boolean; inserted: number; updated: number; deleted: number; error?: string } | null = null;
  try {
    const cal = await prisma.fhCalendar.findUnique({ where: { userId }, select: { icalUrl: true } });
    if (cal?.icalUrl) {
      const r = await syncFhCalendar(userId);
      calendar = { ok: r.ok, inserted: r.inserted, updated: r.updated, deleted: r.deleted, error: r.error };
    }
  } catch (err) {
    calendar = { ok: false, inserted: 0, updated: 0, deleted: 0, error: (err as Error).message };
  }
  return NextResponse.json({ ok: true, ...result, calendar });
}

/** GET /api/mcp/fh-sync — aktueller Stand (zum Pruefen). */
export async function GET(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  return NextResponse.json(await loadFh(await primaryUserId()));
}
