/**
 * Coach-Tagesempfehlungen (Bearer MCP_API_TOKEN) — haben Vorrang vor der Auto-Empfehlung.
 *
 * GET  ?from=yyyy-MM-dd&to=yyyy-MM-dd   -> gesetzte Eintraege
 * POST { days: [{ date, level, headline, focus, reasons, reminders? }] }  -> upsert je Datum
 * POST { clear: "yyyy-MM-dd" | ["yyyy-MM-dd", ...] }                       -> loeschen (wieder Auto)
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { checkMcpAuth } from "@/lib/api/mcp-auth";

export const dynamic = "force-dynamic";

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const daySchema = z.object({
  date: DATE,
  level: z.enum(["recover", "easy", "moderate", "hard"]),
  headline: z.string().min(1).max(160),
  focus: z.string().min(1).max(1000),
  reasons: z.array(z.string().max(300)).max(10).default([]),
  reminders: z.array(z.string().max(300)).max(10).default([]),
});
const bodySchema = z.union([
  z.object({ days: z.array(daySchema).min(1).max(14) }),
  z.object({ clear: z.union([DATE, z.array(DATE).min(1).max(31)]) }),
]);

async function userId(): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { email: process.env.PRIMARY_EMAIL ?? "" }, select: { id: true } });
  return u?.id ?? null;
}
const asDate = (k: string) => new Date(`${k}T00:00:00Z`);

export async function GET(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const uid = await userId();
  if (!uid) return NextResponse.json({ error: "user not found" }, { status: 404 });
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from"), to = sp.get("to");
  const rows = await prisma.coachDayRecommendation.findMany({
    where: { userId: uid, ...(from || to ? { date: { ...(from ? { gte: asDate(from) } : {}), ...(to ? { lte: asDate(to) } : {}) } } : {}) },
    orderBy: { date: "asc" },
    take: 60,
  });
  return NextResponse.json({
    recommendations: rows.map((r) => ({ date: r.date.toISOString().slice(0, 10), level: r.level, headline: r.headline, focus: r.focus, reasons: r.reasons, reminders: r.reminders, updatedAt: r.updatedAt })),
  });
}

export async function POST(req: Request) {
  const denied = checkMcpAuth(req);
  if (denied) return denied;
  const uid = await userId();
  if (!uid) return NextResponse.json({ error: "user not found" }, { status: 404 });
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: "invalid body", details: err instanceof z.ZodError ? err.issues : String(err) }, { status: 400 });
  }
  if ("clear" in body) {
    const dates = Array.isArray(body.clear) ? body.clear : [body.clear];
    const r = await prisma.coachDayRecommendation.deleteMany({ where: { userId: uid, date: { in: dates.map(asDate) } } });
    return NextResponse.json({ ok: true, cleared: r.count, dates });
  }
  for (const d of body.days) {
    const data = { level: d.level, headline: d.headline, focus: d.focus, reasons: d.reasons, reminders: d.reminders };
    await prisma.coachDayRecommendation.upsert({
      where: { userId_date: { userId: uid, date: asDate(d.date) } },
      update: data,
      create: { userId: uid, date: asDate(d.date), ...data },
    });
  }
  return NextResponse.json({ ok: true, saved: body.days.map((d) => d.date) });
}
