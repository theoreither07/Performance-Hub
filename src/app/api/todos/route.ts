/**
 * GET /api/todos — Web-UI Todos (Session-Auth).
 * Web-App benutzt sonst Dexie-Offline-First, aber für Daily Coach + MorningRitual brauchen wir
 * Server-Side ein einfaches Listing.
 */
import { NextResponse } from "next/server";
import { TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") ?? "open";
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") ?? "50")));

  // HINWEIS: Todo hat KEIN deletedAt (kein Soft-Delete) — ein frueherer Filter
  // darauf liess jede Abfrage mit PrismaClientValidationError durchfallen.
  const where = {
    userId: user.id,
    ...(status === "open"
      ? { completedAt: null, status: { notIn: [TaskStatus.DONE, TaskStatus.CANCELLED] } }
      : {}),
  };

  const todos = await prisma.todo.findMany({
    where,
    orderBy: [
      { priority: "asc" },
      { dueDate: "asc" },
      { createdAt: "desc" },
    ],
    take: limit,
  });

  return NextResponse.json({
    items: todos.map((t) => ({
      id: t.id,
      title: t.title,
      completed: !!t.completedAt,
      due: t.dueDate ? t.dueDate.toISOString() : null,
      priority: t.priority,
      projectId: t.projectId,
      area: t.area,
    })),
  });
}
