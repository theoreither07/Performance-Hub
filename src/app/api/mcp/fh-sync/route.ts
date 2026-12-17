import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { checkMcpAuth } from "@/lib/api/mcp-auth";
import { applyFhSync, fhSyncSchema, loadFh } from "@/lib/fh/sync";

export const dynamic = "force-dynamic";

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
  const result = await applyFhSync(await primaryUserId(), parsed.data);
  return NextResponse.json({ ok: true, ...result });
}

/** GET /api/mcp/fh-sync — aktueller Stand (zum Pruefen). */
export async function GET(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  return NextResponse.json(await loadFh(await primaryUserId()));
}
