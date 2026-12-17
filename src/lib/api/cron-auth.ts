/**
 * Auth-Helper fuer Cron-Endpoints.
 * Akzeptiert `X-Cron-Token: <token>` mit Wert aus env COACH_CRON_TOKEN.
 * Timing-sicherer Vergleich (wie mcp-auth.ts) — ein simples `!==` bricht
 * frueh beim ersten Unterschied ab und ist damit theoretisch timeable.
 */
import { NextResponse } from "next/server";

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** True wenn der Request einen gueltigen Cron-Token traegt (fuer Dual-Auth-Routen). */
export function hasValidCronToken(req: Request): boolean {
  const expected = process.env.COACH_CRON_TOKEN;
  const provided = req.headers.get("x-cron-token") ?? "";
  if (!expected || expected.length < 16 || !provided) return false;
  return timingSafeEqualStr(provided, expected);
}

/** 503/401-Response wenn nicht autorisiert, sonst null (Request darf weiter). */
export function checkCronToken(req: Request): NextResponse | null {
  const expected = process.env.COACH_CRON_TOKEN;
  if (!expected || expected.length < 16) {
    return NextResponse.json({ error: "COACH_CRON_TOKEN not configured" }, { status: 503 });
  }
  if (!hasValidCronToken(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}
