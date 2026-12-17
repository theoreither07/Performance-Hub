import { TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  computeGoalTree,
  sportFraction,
  type GoalNode,
  type GoalTodo,
  type SportProgress,
} from "@/lib/goals/progress";

export interface LongTermGoalOption {
  id: string;
  name: string;
  type: string;
  targetDate: string;
}

/** Laedt alle Ziele eines Users samt berechnetem Fortschritt (flach, Baum ueber parentId/childIds). */
export async function loadGoals(userId: string): Promise<{
  goals: GoalNode[];
  longTermGoals: LongTermGoalOption[];
}> {
  const [rows, todos, ltgs] = await Promise.all([
    prisma.goal.findMany({ where: { userId } }),
    prisma.todo.findMany({
      where: { userId, goalId: { not: null }, status: { not: TaskStatus.CANCELLED } },
      select: { id: true, title: true, goalId: true, completedAt: true, status: true, dueDate: true },
      orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
    }),
    prisma.longTermGoal.findMany({
      where: { userId, active: true },
      orderBy: { targetDate: "asc" },
    }),
  ]);

  const todosByGoal = new Map<string, GoalTodo[]>();
  for (const t of todos) {
    if (!t.goalId) continue;
    if (!todosByGoal.has(t.goalId)) todosByGoal.set(t.goalId, []);
    todosByGoal.get(t.goalId)!.push({
      id: t.id,
      title: t.title,
      done: Boolean(t.completedAt) || t.status === TaskStatus.DONE,
      dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    });
  }

  // Aktuelle Messwerte nur fuer die Sportziel-Typen, die wir messen koennen.
  const linkedIds = new Set(rows.map((r) => r.longTermGoalId).filter(Boolean) as string[]);
  const linked = ltgs.filter((l) => linkedIds.has(l.id));
  const needsWeight = linked.some((l) => l.type === "weight");
  const needsVo2 = linked.some((l) => l.type === "vo2max");
  const [lastWeight, lastVo2] = await Promise.all([
    needsWeight
      ? prisma.bodyWeightEntry.findFirst({ where: { userId }, orderBy: { date: "desc" } })
      : null,
    needsVo2 ? prisma.healthMetric.findFirst({ where: { kind: "vo2max" }, orderBy: { date: "desc" } }) : null,
  ]);

  const sportById = new Map<string, SportProgress>();
  for (const l of linked) {
    const current =
      l.type === "weight" ? lastWeight?.weightKg ?? null : l.type === "vo2max" ? lastVo2?.value ?? null : null;
    sportById.set(l.id, {
      name: l.name,
      current,
      target: l.targetValue,
      start: l.startValue,
      unit: l.targetUnit,
      progress: sportFraction(l.startValue, current, l.targetValue),
    });
  }

  const nodes = computeGoalTree(rows, todosByGoal, sportById);
  return {
    goals: Array.from(nodes.values()),
    longTermGoals: ltgs.map((l) => ({
      id: l.id,
      name: l.name,
      type: l.type,
      targetDate: l.targetDate.toISOString().slice(0, 10),
    })),
  };
}
