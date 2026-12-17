import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { naiveViennaToUtc } from "@/lib/utils/vienna-tz";

export const dynamic = "force-dynamic";

/** GET /api/workouts/[id] — vollstaendige Aktivitaet inkl. Detail (Laps, Kurven, Zonen, Route). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await getCurrentUser();
  const { id } = await params;
  const w = await prisma.workoutSession.findUnique({ where: { id }, include: { detail: true } });
  if (!w) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json({
    id: w.id,
    garminActivityId: w.garminActivityId ? w.garminActivityId.toString() : null,
    date: w.date.toISOString().slice(0, 10),
    startTime: naiveViennaToUtc(w.startTime).toISOString(),
    type: w.type,
    name: w.name,
    durationSec: w.durationSec,
    distanceM: w.distanceM,
    calories: w.calories,
    avgHr: w.avgHr,
    maxHr: w.maxHr,
    avgPower: w.avgPower,
    trainingLoad: w.trainingLoad,
    aerobicEffect: w.aerobicEffect,
    anaerobicEffect: w.anaerobicEffect,
    hrZones: w.hrZones,
    rpe: w.rpe,
    feeling: w.feeling,
    notes: w.notes,
    source: w.source,
    detail: w.detail
      ? {
          laps: w.detail.laps,
          hrCurve: w.detail.hrCurve,
          cadenceCurve: w.detail.cadenceCurve,
          hrMaxAt: w.detail.hrMaxAt,
          paceDriftPct: w.detail.paceDriftPct,
          cadenceDriftPct: w.detail.cadenceDriftPct,
          timeInZone: w.detail.timeInZone,
          route: w.detail.route,
        }
      : null,
  });
}

const patchSchema = z.object({
  type: z.string().optional(),
  name: z.string().optional(),
  notes: z.string().nullable().optional(),
  durationSec: z.number().int().min(1).optional(),
  distanceM: z.number().optional(),
  calories: z.number().optional(),
  avgHr: z.number().optional(),
  maxHr: z.number().optional(),
  rpe: z.number().int().min(1).max(10).nullable().optional(),
  feeling: z.number().int().min(1).max(10).nullable().optional(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  await getCurrentUser();
  const { id } = await params;
  const body = patchSchema.parse(await req.json());
  const w = await prisma.workoutSession.update({ where: { id }, data: body });
  return NextResponse.json({ id: w.id });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await getCurrentUser();
  const { id } = await params;
  await prisma.workoutSession.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
