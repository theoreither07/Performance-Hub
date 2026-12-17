/**
 * PATCH  /api/goals/:id — Ziel/Etappe bearbeiten, abhaken (done), verschieben (moveBy).
 * DELETE /api/goals/:id — loescht die Etappe samt allen Unter-Etappen.
 *        Verknuepfte ToDos bleiben bestehen (goalId wird geleert).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(4000).nullable().optional(),
  area: z.enum(["PRIVATE", "FH", "BUSINESS"]).optional(),
  icon: z.string().max(40).nullable().optional(),
  color: z.string().max(20).nullable().optional(),
  targetDate: z.string().date().nullable().optional(),
  longTermGoalId: z.string().nullable().optional(),
  weight: z.number().int().min(1).max(10).optional(),
  done: z.boolean().optional(),
  /** -1 = eine Position nach oben, +1 = nach unten (innerhalb der Geschwister) */
  moveBy: z.union([z.literal(-1), z.literal(1)]).optional(),
  /** Von Hand verschobene Position auf der Zielkarte (relativ zur automatischen) */
  mapDx: z.number().finite().min(-50000).max(50000).nullable().optional(),
  mapDy: z.number().finite().min(-50000).max(50000).nullable().optional(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  const goal = await prisma.goal.findFirst({ where: { id, userId: user.id } });
  if (!goal) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const parsed = patchSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid", issues: parsed.error.issues }, { status: 400 });
  }
  const body = parsed.data;

  if (body.longTermGoalId) {
    const ltg = await prisma.longTermGoal.findFirst({ where: { id: body.longTermGoalId, userId: user.id } });
    if (!ltg) return NextResponse.json({ error: "sport_goal_not_found" }, { status: 404 });
  }

  if (body.moveBy) {
    const siblings = await prisma.goal.findMany({
      where: { userId: user.id, parentId: goal.parentId },
      orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
      select: { id: true },
    });
    const idx = siblings.findIndex((s) => s.id === id);
    const swap = idx + body.moveBy;
    if (idx >= 0 && swap >= 0 && swap < siblings.length) {
      [siblings[idx], siblings[swap]] = [siblings[swap], siblings[idx]];
      // Reihenfolge neu durchnummerieren — robust auch bei doppelten sortOrder-Werten
      await prisma.$transaction(
        siblings.map((s, i) => prisma.goal.update({ where: { id: s.id }, data: { sortOrder: i + 1 } })),
      );
    }
  }

  await prisma.goal.update({
    where: { id },
    data: {
      title: body.title,
      description: body.description,
      area: body.area,
      icon: body.icon,
      color: body.color,
      targetDate: body.targetDate === undefined ? undefined : body.targetDate ? new Date(body.targetDate) : null,
      longTermGoalId: body.longTermGoalId,
      weight: body.weight,
      mapDx: body.mapDx,
      mapDy: body.mapDy,
      doneAt: body.done === undefined ? undefined : body.done ? goal.doneAt ?? new Date() : null,
    },
  });

  // Etappe abhaken/oeffnen haelt die verknuepften ToDos im Gleichschritt,
  // sonst bliebe ein erledigter Schritt in der ToDo-Liste offen (oder umgekehrt).
  if (body.done !== undefined) {
    await prisma.todo.updateMany({
      where: { userId: user.id, goalId: id, status: { not: TaskStatus.CANCELLED } },
      data: body.done
        ? { status: TaskStatus.DONE, completedAt: new Date() }
        : { status: TaskStatus.TODO, completedAt: null },
    });
  }

  // Bereich eines Ziels gilt fuer seinen ganzen Baum
  if (body.area && body.area !== goal.area) {
    const ids: string[] = [];
    let frontier = [id];
    while (frontier.length) {
      const kids = await prisma.goal.findMany({
        where: { userId: user.id, parentId: { in: frontier } },
        select: { id: true },
      });
      frontier = kids.map((k) => k.id);
      ids.push(...frontier);
    }
    if (ids.length) {
      await prisma.goal.updateMany({ where: { id: { in: ids } }, data: { area: body.area } });
    }
  }

  return NextResponse.json({ id });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  const goal = await prisma.goal.findFirst({ where: { id, userId: user.id } });
  if (!goal) return NextResponse.json({ error: "not_found" }, { status: 404 });
  // Unter-Etappen gehen per onDelete: Cascade mit, ToDos per SetNull nicht.
  await prisma.goal.delete({ where: { id } });
  return NextResponse.json({ id, parentId: goal.parentId });
}
