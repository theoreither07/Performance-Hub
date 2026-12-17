/**
 * Leistungsstatistiken (intervals.icu-Stil) fuer /health/leistung.
 * Query: ?days=90|180|365 (default 90).
 */
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { computePerformanceStats } from "@/lib/health/performance-stats";

export const dynamic = "force-dynamic";

const ALLOWED_WINDOWS = new Set([42, 90, 180, 365]);

export async function GET(req: Request) {
  // Defense-in-Depth wie /api/health/metrics: Single-User-Daten ohne userId.
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const raw = Number(searchParams.get("days") ?? "90");
  const days = ALLOWED_WINDOWS.has(raw) ? raw : 90;

  const stats = await computePerformanceStats(days);
  return NextResponse.json(stats);
}
