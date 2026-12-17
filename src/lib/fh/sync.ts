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
import { STUDY, semesterInfo, semesterOf } from "./semester";

export { STUDY, semesterInfo, semesterOf };

const LEGACY_CONTAINER_TITLE = "Abgaben & Prüfungen";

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

/** Kalendertag (Wiener Zeit) als UTC-Mitternacht fuer @db.Date-Spalten. */
function dayOnly(d: Date | null): Date | null {
  return d ? new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) : null;
}

function parseDue(v?: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/* ---------- Studienstruktur: FH -> Semester -> Lehrveranstaltung -> Abgabe ---------- */

/** FH-Hauptziel + alle Semester sicherstellen, gibt Semester-IDs (Index 1..N) zurueck. */
export async function ensureStudyTree(userId: string): Promise<Map<number, string>> {
  let root = await prisma.goal.findFirst({
    where: { userId, area: "FH", parentId: null },
    orderBy: { createdAt: "asc" },
  });
  const finalEnd = semesterInfo(STUDY.semesters).end;
  if (!root) {
    root = await prisma.goal.create({
      data: { userId, area: "FH", title: "FH abschließen", icon: "graduation", targetDate: finalEnd },
    });
  } else if (!root.targetDate) {
    await prisma.goal.update({ where: { id: root.id }, data: { targetDate: finalEnd } });
  }
  const kids = await prisma.goal.findMany({ where: { userId, parentId: root.id }, select: { id: true, title: true } });
  const ids = new Map<number, string>();
  for (let n = 1; n <= STUDY.semesters; n++) {
    const info = semesterInfo(n);
    const found = kids.find((k) => k.title.startsWith(`${n}. Semester`));
    if (found) { ids.set(n, found.id); continue; }
    const g = await prisma.goal.create({
      data: {
        userId, parentId: root.id, area: "FH", title: info.title, icon: "book",
        description: `${info.label} · ${STUDY.ectsPerSemester} ECTS`,
        targetDate: info.end, weight: STUDY.ectsPerSemester, sortOrder: n,
      },
    });
    ids.set(n, g.id);
  }
  return ids;
}

async function courseGoalId(userId: string, semesterId: string, course: string | null, cache: Map<string, string>) {
  const title = (course ?? "").trim() || "Sonstiges";
  const k = `${semesterId}|${title}`;
  const hit = cache.get(k);
  if (hit) return hit;
  const existing = await prisma.goal.findFirst({ where: { userId, parentId: semesterId, title }, select: { id: true } });
  const id = existing?.id ?? (await prisma.goal.create({
    data: { userId, parentId: semesterId, area: "FH", title, icon: "book" },
  })).id;
  cache.set(k, id);
  return id;
}

export async function applyFhSync(userId: string, input: FhSyncInput) {
  const result = { deadlines: 0, stages: 0, todos: 0 };
  const now = new Date();

  if (input.deadlines) {
    const semesters = await ensureStudyTree(userId);
    const courseCache = new Map<string, string>();
    for (const d of input.deadlines) {
      const due = parseDue(d.due);
      const title = (d.title ?? "").trim() || "(ohne Titel)";
      const row = await prisma.fhDeadline.upsert({
        where: { userId_externalId: { userId, externalId: d.id } },
        update: { title, course: d.course ?? null, due, url: d.url ?? null, kind: d.kind ?? null, graded: d.graded ?? null },
        create: { userId, externalId: d.id, title, course: d.course ?? null, due, url: d.url ?? null, kind: d.kind ?? null, graded: d.graded ?? null },
      });
      result.deadlines++;

      const semesterId = semesters.get(semesterOf(due ?? now))!;
      const parentId = await courseGoalId(userId, semesterId, d.course ?? null, courseCache);
      // Vorbei = erledigt (die Frist ist durch), ausser es ist ausdruecklich offen markiert
      const doneAt = d.done ? now : due && due < now ? due : null;

      if (row.goalId) {
        await prisma.goal.updateMany({
          where: { id: row.goalId, userId },
          data: { title, targetDate: dayOnly(due), parentId },
        });
        if (doneAt) {
          await prisma.goal.updateMany({ where: { id: row.goalId, userId, doneAt: null }, data: { doneAt } });
        }
      } else {
        const stage = await prisma.goal.create({
          data: { userId, parentId, area: "FH", title, targetDate: dayOnly(due), icon: "file-text", doneAt },
        });
        await prisma.fhDeadline.update({ where: { id: row.id }, data: { goalId: stage.id } });
        result.stages++;
      }
    }
    // Abgaben, die im Artifact nicht mehr existieren, entfernen (Etappen bleiben)
    await prisma.fhDeadline.deleteMany({
      where: { userId, externalId: { notIn: input.deadlines.map((d) => d.id) } },
    });
    // alten Sammel-Knoten aufraeumen, sobald er leer ist
    const legacy = await prisma.goal.findFirst({
      where: { userId, title: LEGACY_CONTAINER_TITLE },
      select: { id: true, _count: { select: { children: true } } },
    });
    if (legacy && legacy._count.children === 0) await prisma.goal.delete({ where: { id: legacy.id } });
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
