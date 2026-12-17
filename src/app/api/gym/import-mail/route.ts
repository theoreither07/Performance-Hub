/**
 * POST /api/gym/import-mail — Alpha-Progression-Exporte automatisch aus Gmail ziehen.
 * Auth: User-Session ODER X-Cron-Token (fuer kuenftige Hintergrund-Automatisierung).
 * Idempotent — die Gym-Seite ruft das bei jedem Oeffnen auf.
 */
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { hasValidCronToken } from "@/lib/api/cron-auth";
import { importAlphaExportsFromGmail } from "@/lib/gym/mail-import";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  if (!hasValidCronToken(req)) {
    const session = await auth();
    if (!session?.user?.email) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }

  const result = await importAlphaExportsFromGmail();
  return NextResponse.json(result);
}
