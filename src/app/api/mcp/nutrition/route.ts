/**
 * GET /api/mcp/nutrition?weekStart=yyyy-MM-dd (Bearer MCP_API_TOKEN)
 * Ernaehrungsziel je Tag nach Trainingsplan, Zufuhr (MyFitnessPal), Rueckblick-Statistik
 * und Prognose. Default: aktuelle Woche.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { checkMcpAuth } from "@/lib/api/mcp-auth";
import { format, startOfWeek } from "date-fns";
import { loadNutritionPlan, nutritionPlanText } from "@/lib/nutrition/plan";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const u = await prisma.user.findUnique({ where: { email: process.env.PRIMARY_EMAIL ?? "" }, select: { id: true } });
  if (!u) return NextResponse.json({ error: "user not found" }, { status: 404 });
  const ws = new URL(req.url).searchParams.get("weekStart");
  if (ws && !/^\d{4}-\d{2}-\d{2}$/.test(ws)) return NextResponse.json({ error: "weekStart yyyy-MM-dd" }, { status: 400 });
  const now = new Date();
  const weekStart = ws ?? format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd");
  const plan = await loadNutritionPlan(u.id, weekStart, format(now, "yyyy-MM-dd"));
  return NextResponse.json({ summary: nutritionPlanText(plan), ...plan });
}
