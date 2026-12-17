/**
 * POST /api/goals/:id/todo — macht aus einer Etappe ein ToDo (Standard: faellig heute).
 * Das ToDo erscheint ueber den normalen Sync auch in der ToDo-Liste; Abhaken dort
 * zahlt auf den Fortschritt des Ziels ein.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { endOfDay } from "date-fns";

export const dynamic = "force-dynamic";

const schema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  dueDate: z.string().date().nullable().optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  const goal = await prisma.goal.findFirst({ where: { id, userId: user.id } });
  if (!goal) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid", issues: parsed.error.issues }, { status: 400 });
  }
  const body = parsed.data;

  const todo = await prisma.todo.create({
    data: {
      userId: user.id,
      area: goal.area,
      title: body.title ?? goal.title,
      goalId: goal.id,
      dueDate:
        body.dueDate === null ? null : body.dueDate ? new Date(`${body.dueDate}T12:00:00`) : endOfDay(new Date()),
    },
  });
  return NextResponse.json({ id: todo.id });
}
