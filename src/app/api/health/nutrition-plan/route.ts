/**
 * GET /api/health/nutrition-plan?weekStart=yyyy-MM-dd (Session)
 * Ernaehrungsziel je Tag nach Trainingsplan + Zufuhr + Rueckblick (fuer Ernaehrungsseite/Training heute).
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/api/get-user";
import { format, startOfWeek } from "date-fns";
import { loadNutritionPlan } from "@/lib/nutrition/plan";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  const ws = new URL(req.url).searchParams.get("weekStart");
  if (ws && !/^\d{4}-\d{2}-\d{2}$/.test(ws)) return NextResponse.json({ error: "weekStart yyyy-MM-dd" }, { status: 400 });
  const now = new Date();
  const weekStart = ws ?? format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd");
  return NextResponse.json(await loadNutritionPlan(user.id, weekStart, format(now, "yyyy-MM-dd")));
}
