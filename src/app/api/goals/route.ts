/**
 * GET  /api/goals — alle Ziele + Etappen mit berechnetem Fortschritt (flach).
 * POST /api/goals — neues Ziel (parentId leer) oder neue Etappe (parentId gesetzt).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { loadGoals } from "@/lib/goals/load";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json(await loadGoals(user.id));
}

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  parentId: z.string().nullable().optional(),
  area: z.enum(["PRIVATE", "FH", "BUSINESS"]).optional(),
  description: z.string().max(4000).nullable().optional(),
  icon: z.string().max(40).nullable().optional(),
  color: z.string().max(20).nullable().optional(),
  targetDate: z.string().date().nullable().optional(),
  longTermGoalId: z.string().nullable().optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const parsed = createSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid", issues: parsed.error.issues }, { status: 400 });
  }
  const body = parsed.data;

  let area = body.area ?? "PRIVATE";
  if (body.parentId) {
    const parent = await prisma.goal.findFirst({ where: { id: body.parentId, userId: user.id } });
    if (!parent) return NextResponse.json({ error: "parent_not_found" }, { status: 404 });
    // Etappen erben den Bereich ihres Ziels
    area = body.area ?? parent.area;
  }
  if (body.longTermGoalId) {
    const ltg = await prisma.longTermGoal.findFirst({ where: { id: body.longTermGoalId, userId: user.id } });
    if (!ltg) return NextResponse.json({ error: "sport_goal_not_found" }, { status: 404 });
  }

  const last = await prisma.goal.findFirst({
    where: { userId: user.id, parentId: body.parentId ?? null },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });

  const goal = await prisma.goal.create({
    data: {
      userId: user.id,
      parentId: body.parentId ?? null,
      area,
      title: body.title,
      description: body.description ?? null,
      icon: body.icon ?? null,
      color: body.color ?? null,
      targetDate: body.targetDate ? new Date(body.targetDate) : null,
      longTermGoalId: body.longTermGoalId ?? null,
      sortOrder: (last?.sortOrder ?? 0) + 1,
    },
  });
  return NextResponse.json({ id: goal.id });
}
