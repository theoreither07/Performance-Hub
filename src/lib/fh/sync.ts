/**
 * Uebernimmt die FH-Daten aus dem Claude-Artifact "Startnummer & Semester"
 * (Abgaben, Stundenplan, Briefing, To-Dos, Training) ins Dashboard.
 *
 * - Abgaben  -> FhDeadline + Spiegel-Etappe unter dem Ziel "Abgaben & Pruefungen"
 * - To-Dos   -> normale Todos (area FH), idempotent ueber clientId "fh:<id>"
 * - Rest     -> FhState (JSON, wird 1:1 angezeigt)
 */
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";

export const CONTAINER_TITLE = "Abgaben & Prüfungen";

const deadlineSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional().nullable(),
  course: z.string().optional().nullable(),
  due: z.string().optional().nullable(),
  url: z.string().optional().nullable(),
  kind: z.string().optional().nullable(),
  graded: z.boolean().optional().nullable(),
  done: z.boolean().optional().nullable(),
});
const todoSchema = z.object({
  id: z.string().min(1),
  text: z.string().optional().nullable(),
  done: z.boolean().optional().nullable(),
});

export const fhSyncSchema = z.object({
  deadlines: z.array(deadlineSchema).optional(),
  schedule: z.array(z.record(z.unknown())).optional(),
  briefing: z.record(z.unknown()).nullable().optional(),
  briefingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  meta: z.record(z.unknown()).nullable().optional(),
  sport: z.record(z.unknown()).nullable().optional(),
  todos: z.array(todoSchema).optional(),
});
export type FhSyncInput = z.infer<typeof fhSyncSchema>;

function parseDue(v?: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Ziel "Abgaben & Pruefungen" finden oder anlegen (unter dem ersten FH-Hauptziel). */
async function containerGoalId(userId: string): Promise<string> {
  const existing = await prisma.goal.findFirst({
    where: { userId, title: CONTAINER_TITLE },
    select: { id: true },
  });
  if (existing) return existing.id;
  const fhRoot = await prisma.goal.findFirst({
    where: { userId, area: "FH", parentId: null },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  const created = await prisma.goal.create({
    data: {
      userId,
      parentId: fhRoot?.id ?? null,
      area: "FH",
      title: CONTAINER_TITLE,
      icon: "calendar-check",
      description: "Kommt automatisch aus deinem FH-Briefing (Moodle/CIS).",
      sortOrder: 999,
    },
  });
  return created.id;
}

export async function applyFhSync(userId: string, input: FhSyncInput) {
  const result = { deadlines: 0, stages: 0, todos: 0 };
  const now = new Date();
  const yesterday = new Date(now.getTime() - 86_400_000);

  if (input.deadlines) {
    const parent = await containerGoalId(userId);
    for (const d of input.deadlines) {
      const due = parseDue(d.due);
      const title = (d.title ?? "").trim() || "(ohne Titel)";
      const row = await prisma.fhDeadline.upsert({
        where: { userId_externalId: { userId, externalId: d.id } },
        update: { title, course: d.course ?? null, due, url: d.url ?? null, kind: d.kind ?? null, graded: d.graded ?? null },
        create: { userId, externalId: d.id, title, course: d.course ?? null, due, url: d.url ?? null, kind: d.kind ?? null, graded: d.graded ?? null },
      });
      result.deadlines++;

      const stageTitle = d.course ? `${title} (${d.course})` : title;
      if (row.goalId) {
        await prisma.goal.updateMany({
          where: { id: row.goalId, userId },
          data: { title: stageTitle, targetDate: due },
        });
        if (d.done) {
          await prisma.goal.updateMany({ where: { id: row.goalId, userId, doneAt: null }, data: { doneAt: now } });
        }
      } else if (!due || due >= yesterday) {
        // nur kommende Abgaben als Etappe anlegen, alte nicht nachtragen
        const stage = await prisma.goal.create({
          data: {
            userId, parentId: parent, area: "FH", title: stageTitle, targetDate: due, icon: "file-text",
            doneAt: d.done ? now : null,
          },
        });
        await prisma.fhDeadline.update({ where: { id: row.id }, data: { goalId: stage.id } });
        result.stages++;
      }
    }
    // Abgaben, die im Artifact nicht mehr existieren, entfernen (Etappen bleiben)
    await prisma.fhDeadline.deleteMany({
      where: { userId, externalId: { notIn: input.deadlines.map((d) => d.id) } },
    });
  }

  if (input.todos) {
    for (const t of input.todos) {
      const text = (t.text ?? "").trim();
      if (!text) continue;
      const clientId = `fh:${t.id}`;
      const existing = await prisma.todo.findUnique({ where: { clientId }, select: { id: true, status: true } });
      if (!existing) {
        await prisma.todo.create({
          data: {
            userId, clientId, area: "FH", title: text,
            status: t.done ? "DONE" : "TODO",
            completedAt: t.done ? now : null,
          },
        });
      } else {
        // nur in Richtung "erledigt" uebernehmen — im Dashboard abgehakte bleiben abgehakt
        await prisma.todo.update({
          where: { clientId },
          data: {
            title: text,
            ...(t.done && existing.status !== "DONE" ? { status: "DONE", completedAt: now } : {}),
          },
        });
      }
      result.todos++;
    }
  }

  const stateData = {
    ...(input.schedule !== undefined ? { schedule: input.schedule as object } : {}),
    ...(input.briefing !== undefined ? { briefing: (input.briefing ?? undefined) as object | undefined, briefingDate: input.briefingDate ?? null } : {}),
    ...(input.meta !== undefined ? { meta: (input.meta ?? undefined) as object | undefined } : {}),
    ...(input.sport !== undefined ? { sport: (input.sport ?? undefined) as object | undefined } : {}),
  };
  await prisma.fhState.upsert({
    where: { userId },
    update: stateData,
    create: { userId, ...stateData },
  });

  // Was im Dashboard erledigt wurde, damit Claude es im Artifact nachziehen kann
  const doneHere = await prisma.todo.findMany({
    where: { userId, clientId: { startsWith: "fh:" }, status: "DONE" },
    select: { clientId: true },
  });
  return { ...result, doneInDashboard: doneHere.map((t) => t.clientId!.slice(3)) };
}

export async function loadFh(userId: string) {
  const [state, deadlines] = await Promise.all([
    prisma.fhState.findUnique({ where: { userId } }),
    prisma.fhDeadline.findMany({
      where: { userId },
      orderBy: [{ due: "asc" }],
      include: { goal: { select: { id: true, doneAt: true } } },
    }),
  ]);
  return {
    updatedAt: state?.updatedAt.toISOString() ?? null,
    schedule: (state?.schedule as unknown[] | null) ?? [],
    briefing: state?.briefing ?? null,
    briefingDate: state?.briefingDate ?? null,
    meta: state?.meta ?? null,
    sport: state?.sport ?? null,
    deadlines: deadlines.map((d) => ({
      id: d.id,
      title: d.title,
      course: d.course,
      due: d.due?.toISOString() ?? null,
      url: d.url,
      kind: d.kind,
      graded: d.graded,
      goalId: d.goalId,
      done: Boolean(d.goal?.doneAt),
    })),
  };
}
