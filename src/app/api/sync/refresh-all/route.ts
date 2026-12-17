import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/api/get-user";
import { invalidateHealthContext } from "@/lib/health/metrics-cache";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

/**
 * POST /api/sync/refresh-all
 * Leert den Server-HealthContext-Cache (die UI laedt danach alle Health-Daten
 * frisch aus der DB) und meldet, wann Garmin und MFP zuletzt erfolgreich
 * synchronisiert haben.
 *
 * Holt selbst KEINE Daten von Garmin/MFP: Die Syncs laufen per Windows Task
 * Scheduler auf dem PC (Garmin stuendlich, MFP alle 2h) und schreiben direkt in
 * die Datenbank. Frueher schrieb dieser Endpoint eine Trigger-Datei fuer einen
 * Docker-Sidecar, den es hier nicht gibt, und meldete trotzdem Erfolg.
 */
export async function POST() {
  const user = await getCurrentUser();
  invalidateHealthContext(user.id);

  const [garmin, mfp] = await Promise.all([
    prisma.garminSyncRun.findFirst({ where: { success: true }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
    prisma.mfpSyncRun.findFirst({ where: { success: true }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
  ]);

  return NextResponse.json({
    ok: true,
    lastGarmin: garmin?.finishedAt?.toISOString() ?? null,
    lastMfp: mfp?.finishedAt?.toISOString() ?? null,
    at: new Date().toISOString(),
  });
}
