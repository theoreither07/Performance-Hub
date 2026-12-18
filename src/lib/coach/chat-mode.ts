/**
 * Coach-Chat-Modus:
 *  - "claude":  Nachrichten aus der Chat-Blase werden nur gespeichert; Claude (ueber das
 *               Claude-Abo, Scheduled Task) holt offene Nachrichten per /api/mcp/coach-chat
 *               ab, antwortet und passt den Plan an. Antwort kommt verzoegert.
 *  - "instant": Gratis-Modell antwortet sofort (bisheriges Verhalten).
 * Gespeichert in TrainingProfile.weeklyPlan.coachChatMode (Default "claude").
 */
import { prisma } from "@/lib/db/prisma";

export type CoachChatMode = "claude" | "instant";

export function chatModeFrom(weeklyPlan: unknown): CoachChatMode {
  const m = (weeklyPlan as { coachChatMode?: string } | null)?.coachChatMode;
  return m === "instant" ? "instant" : "claude";
}

export async function getChatMode(userId: string): Promise<CoachChatMode> {
  const p = await prisma.trainingProfile.findUnique({ where: { userId }, select: { weeklyPlan: true } });
  return chatModeFrom(p?.weeklyPlan);
}

export async function setChatMode(userId: string, mode: CoachChatMode): Promise<void> {
  const p = await prisma.trainingProfile.findUnique({ where: { userId }, select: { weeklyPlan: true } });
  const wp = (p?.weeklyPlan && typeof p.weeklyPlan === "object" ? p.weeklyPlan : {}) as Record<string, unknown>;
  const next = { ...wp, coachChatMode: mode };
  await prisma.trainingProfile.upsert({
    where: { userId },
    update: { weeklyPlan: next as never },
    create: { userId, weeklyPlan: next as never },
  });
}
