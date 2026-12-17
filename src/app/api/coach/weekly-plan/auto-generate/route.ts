import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { checkCronToken } from "@/lib/api/cron-auth";
import { generateWeeklyPlanForUser } from "../route";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const PRIMARY_EMAIL = process.env.PRIMARY_EMAIL ?? "";

export async function POST(req: Request) {
  const denied = checkCronToken(req);
  if (denied) return denied;
  const user = await prisma.user.findUnique({ where: { email: PRIMARY_EMAIL } });
  if (!user) return NextResponse.json({ error: "primary user not found" }, { status: 404 });

  const result = await generateWeeklyPlanForUser(user.id);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 502 });
  return NextResponse.json({ ok: true, provider: result.provider, model: result.model, weekStart: result.weekStart });
}
