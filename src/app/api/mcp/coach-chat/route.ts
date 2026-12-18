/**
 * Bruecke Dashboard-Chat <-> Claude (Claude-Abo, Scheduled Task).
 *
 * GET  /api/mcp/coach-chat
 *   Offene Threads: letzte Nachricht ist vom User. Pro Thread der Verlauf (max. 20
 *   Nachrichten) und die unbeantworteten User-Nachrichten.
 * POST /api/mcp/coach-chat  { topic: string | null, content: string, actions?: [{type,label}] }
 *   Speichert Claudes Antwort im Thread. actions = Hinweise fuer die UI (z. B. "Wochenplan angepasst").
 *
 * Auth: Bearer MCP_API_TOKEN.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { checkMcpAuth } from "@/lib/api/mcp-auth";
import { getChatMode } from "@/lib/coach/chat-mode";
import { subDays } from "date-fns";

export const dynamic = "force-dynamic";

async function primaryUserId(): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { email: process.env.PRIMARY_EMAIL ?? "" }, select: { id: true } });
  return u?.id ?? null;
}

export async function GET(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const userId = await primaryUserId();
  if (!userId) return NextResponse.json({ error: "user not found" }, { status: 404 });

  const msgs = await prisma.coachChatMessage.findMany({
    where: { userId, createdAt: { gte: subDays(new Date(), 30) } },
    orderBy: { createdAt: "asc" },
    select: { id: true, role: true, content: true, topic: true, createdAt: true },
  });
  const byTopic = new Map<string, typeof msgs>();
  for (const m of msgs) {
    const k = m.topic ?? "";
    (byTopic.get(k) ?? byTopic.set(k, []).get(k)!).push(m);
  }

  const pending = [];
  for (const [k, list] of byTopic) {
    if (list[list.length - 1]?.role !== "user") continue;
    let i = list.length - 1;
    while (i > 0 && list[i - 1].role === "user") i--;
    const fmt = (m: (typeof list)[number]) => ({ role: m.role, content: m.content, at: m.createdAt.toISOString() });
    pending.push({
      topic: k === "" ? null : k,
      unanswered: list.slice(i).map(fmt),
      history: list.slice(Math.max(0, i - 20), i).map(fmt),
    });
  }

  return NextResponse.json({ mode: await getChatMode(userId), pending });
}

const postSchema = z.object({
  topic: z.string().max(40).nullable(),
  content: z.string().min(1).max(8000),
  actions: z.array(z.object({ type: z.string().max(40), label: z.string().max(200) })).max(10).optional(),
});

export async function POST(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const userId = await primaryUserId();
  if (!userId) return NextResponse.json({ error: "user not found" }, { status: 404 });
  let body: z.infer<typeof postSchema>;
  try {
    body = postSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: "invalid body", details: err instanceof z.ZodError ? err.issues : String(err) }, { status: 400 });
  }
  const msg = await prisma.coachChatMessage.create({
    data: {
      userId, role: "assistant", content: body.content, topic: body.topic,
      actions: body.actions?.length ? (body.actions as never) : undefined,
    },
  });
  return NextResponse.json({ ok: true, id: msg.id });
}
