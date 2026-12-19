/**
 * Ziele fuer Claude (Bearer MCP_API_TOKEN) — damit im Claude-Chat beschriebene
 * Ziele direkt auf der Zielkarte landen.
 *
 * GET  /api/mcp/goals — Zielbaum kompakt (id, parentId, Bereich, Titel, Datum,
 *      erledigt, Fortschritt, Beschreibung) + aktive Rennen/Sportziele des Coaches.
 * POST /api/mcp/goals — ohne id: neues Ziel/Etappe; mit id: bestehendes aendern.
 *      parentTitle statt parentId moeglich (z. B. "Gym", "Rennen").
 *      race: { name, date } legt zusaetzlich ein Rennen fuer den Trainingscoach an
 *      (Periodisierung plant darauf hin) und verknuepft es mit dem Ziel.
 * Geloescht wird hier nichts (das bleibt der Zielkarte vorbehalten).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { checkMcpAuth } from "@/lib/api/mcp-auth";
import { loadGoals } from "@/lib/goals/load";

export const dynamic = "force-dynamic";

async function primaryUserId(): Promise<string> {
  const u = await prisma.user.findUnique({ where: { email: process.env.PRIMARY_EMAIL ?? "" } });
  if (!u) throw new Error("Primary user not found");
  return u.id;
}

export async function GET(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const userId = await primaryUserId();
  const [{ goals }, races] = await Promise.all([
    loadGoals(userId),
    prisma.longTermGoal.findMany({
      where: { userId, active: true },
      select: { id: true, name: true, type: true, targetDate: true, notes: true },
      orderBy: { targetDate: "asc" },
    }),
  ]);
  return NextResponse.json({
    hint: "Bereiche: PRIVATE = Privat, FH = Studium, BUSINESS = Beruflich. Ziele mit parentId=null sind Hauptziele, alle anderen Etappen darunter.",
    goals: goals.map((g) => ({
      id: g.id,
      parentId: g.parentId,
      area: g.area,
      title: g.title,
      targetDate: g.targetDate,
      done: g.done,
      progress: Math.round(g.progress * 100),
      description: g.description,
      linkedRaceId: g.longTermGoalId,
    })),
    coachRaces: races.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      date: r.targetDate.toISOString().slice(0, 10),
      notes: r.notes,
    })),
  });
}

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum als YYYY-MM-DD");

const schema = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  area: z.enum(["PRIVATE", "FH", "BUSINESS"]).optional(),
  parentId: z.string().nullable().optional(),
  parentTitle: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(4000).nullable().optional(),
  targetDate: dateStr.nullable().optional(),
  icon: z.enum([
    "target", "graduation", "briefcase", "plane", "globe", "languages", "mountain", "trophy",
    "footprints", "bike", "dumbbell", "heart", "book", "rocket", "wallet", "home", "users", "music",
  ]).nullable().optional(),
  done: z.boolean().optional(),
  race: z.object({ name: z.string().trim().min(1).max(200), date: dateStr, notes: z.string().max(1000).optional() }).optional(),
});

export async function POST(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid", issues: parsed.error.issues }, { status: 400 });
  }
  const b = parsed.data;
  const userId = await primaryUserId();

  // Eltern-Ziel per Titel aufloesen (eindeutig, sonst Rueckfrage)
  let parentId = b.parentId;
  if (parentId === undefined && b.parentTitle) {
    const matches = await prisma.goal.findMany({
      where: { userId, title: { equals: b.parentTitle, mode: "insensitive" }, ...(b.area ? { area: b.area } : {}) },
      select: { id: true, title: true, area: true },
    });
    if (matches.length === 0) return NextResponse.json({ error: `Kein Ziel mit Titel "${b.parentTitle}" gefunden. list_goals pruefen.` }, { status: 404 });
    if (matches.length > 1) return NextResponse.json({ error: `"${b.parentTitle}" ist nicht eindeutig — parentId angeben.`, matches }, { status: 409 });
    parentId = matches[0].id;
  }
  if (parentId) {
    const parent = await prisma.goal.findFirst({ where: { id: parentId, userId } });
    if (!parent) return NextResponse.json({ error: "parent_not_found" }, { status: 404 });
  }

  // Optional: Rennen fuer den Coach (nur mit konkretem Datum)
  let raceId: string | undefined;
  if (b.race) {
    const existing = await prisma.longTermGoal.findFirst({ where: { userId, name: b.race.name, active: true } });
    const race = existing
      ? await prisma.longTermGoal.update({ where: { id: existing.id }, data: { targetDate: new Date(`${b.race.date}T00:00:00Z`), notes: b.race.notes ?? existing.notes } })
      : await prisma.longTermGoal.create({
          data: {
            userId, type: "race", name: b.race.name, active: true,
            targetDate: new Date(`${b.race.date}T00:00:00Z`),
            startDate: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z"),
            notes: b.race.notes ?? null,
          },
        });
    raceId = race.id;
  }

  const td = b.targetDate === undefined ? undefined : b.targetDate ? new Date(`${b.targetDate}T00:00:00Z`) : null;

  if (b.id) {
    const goal = await prisma.goal.findFirst({ where: { id: b.id, userId } });
    if (!goal) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (parentId === b.id) return NextResponse.json({ error: "Ein Ziel kann nicht unter sich selbst haengen." }, { status: 400 });
    const updated = await prisma.goal.update({
      where: { id: b.id },
      data: {
        title: b.title,
        area: b.area,
        parentId,
        description: b.description,
        targetDate: td,
        icon: b.icon,
        longTermGoalId: raceId,
        doneAt: b.done === undefined ? undefined : b.done ? goal.doneAt ?? new Date() : null,
      },
    });
    return NextResponse.json({ ok: true, action: "updated", id: updated.id, title: updated.title, raceId: raceId ?? null });
  }

  if (!b.title) return NextResponse.json({ error: "title fehlt" }, { status: 400 });
  const area = b.area ?? (parentId ? (await prisma.goal.findUnique({ where: { id: parentId }, select: { area: true } }))!.area : "PRIVATE");
  const last = await prisma.goal.findFirst({
    where: { userId, parentId: parentId ?? null },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  const goal = await prisma.goal.create({
    data: {
      userId,
      parentId: parentId ?? null,
      area,
      title: b.title,
      description: b.description ?? null,
      targetDate: td ?? null,
      icon: b.icon ?? null,
      longTermGoalId: raceId ?? null,
      sortOrder: (last?.sortOrder ?? 0) + 1,
    },
  });
  return NextResponse.json({ ok: true, action: "created", id: goal.id, title: goal.title, area: goal.area, parentId: goal.parentId, raceId: raceId ?? null });
}
