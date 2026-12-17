/**
 * PATCH  /api/goals/todo/:todoId — ein mit einem Ziel verknuepftes ToDo abhaken / wieder oeffnen.
 * DELETE /api/goals/todo/:todoId — Verknuepfung loesen (das ToDo selbst bleibt).
 * Aenderungen kommen ueber den Pull-Sync (updatedAt) auch in die Offline-ToDo-Liste.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";

export const dynamic = "force-dynamic";

const schema = z.object({ done: z.boolean() });

export async function PATCH(req: Request, { params }: { params: Promise<{ todoId: string }> }) {
  const user = await getCurrentUser();
  const { todoId } = await params;
  const todo = await prisma.todo.findFirst({ where: { id: todoId, userId: user.id, goalId: { not: null } } });
  if (!todo) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });

  await prisma.todo.update({
    where: { id: todoId },
    data: parsed.data.done
      ? { status: TaskStatus.DONE, completedAt: todo.completedAt ?? new Date() }
      : { status: TaskStatus.TODO, completedAt: null },
  });
  return NextResponse.json({ id: todoId });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ todoId: string }> }) {
  const user = await getCurrentUser();
  const { todoId } = await params;
  const todo = await prisma.todo.findFirst({ where: { id: todoId, userId: user.id } });
  if (!todo) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await prisma.todo.update({ where: { id: todoId }, data: { goalId: null } });
  return NextResponse.json({ id: todoId });
}
