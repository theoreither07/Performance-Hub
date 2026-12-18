/**
 * POST /api/coach/week-plan/schedule — Tagesplanung der Trainingswoche.
 *
 * Body: { trainings?: string, weekStart?: "yyyy-MM-dd", apply?: boolean (default true),
 *         commuteMinutes?: number | null }
 *
 * Genutzt von "Meine Trainings einplanen" (apply=true) und vom Generieren-Button im
 * Wochenplaner (apply=false, nur Draft). Logik in scheduleWeekForUser.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/api/get-user";
import { scheduleWeekForUser } from "@/lib/coach/week-schedule";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const schema = z.object({
  // optional: leer = der Coach stellt die Woche selbst aus Zielen/Phase zusammen
  trainings: z.string().max(4000).default(""),
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  apply: z.boolean().optional(),
  // Heimweg FH -> zuhause (min); wird im Profil gespeichert. null = unbekannt
  commuteMinutes: z.number().int().min(0).max(300).nullable().optional(),
});

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    const body = schema.parse(await req.json());
    const result = await scheduleWeekForUser(user.id, {
      weekStart: body.weekStart,
      trainings: body.trainings,
      apply: body.apply ?? true,
      commuteMinutes: body.commuteMinutes,
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status ?? 502 });
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Einplanung fehlgeschlagen: ${msg}` }, { status: 500 });
  }
}
