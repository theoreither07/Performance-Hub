/**
 * Gemeinsame Google-Kalender-Helfer fuer die Session-Operationen des
 * Wochenplaners (move / edit / delete / add). Alle spiegeln Aenderungen nur
 * dann in den Google-Kalender, wenn der Plan bereits "applied" ist — sonst
 * bleibt es beim Draft im Grid.
 */
import { prisma } from "@/lib/db/prisma";
import {
  getAccessToken,
  calendarEventsList,
} from "@/lib/api/google-fetch";

export interface CalSession {
  start: string;
  end: string;
  type: string;
  title: string;
  intensityStrength?: number;
  intensityCardio?: number;
  exercises?: Array<{ name: string; sets: number; reps: string; intensity?: string; notes?: string }>;
  cardio?: { subType?: string; distanceKm?: number; durationMin?: number; zone?: string; hrTarget?: number };
  reasoning?: string;
}

/** Google-Calendar colorId je Session-Typ (wie in week-plan-apply.ts). */
export function sessionColorId(type: string): string {
  return type === "strength" ? "10"
    : type === "cardio" || type === "long_cardio" ? "1"
    : type === "mobility" ? "8"
    : "1";
}

/** Menschlich lesbare Event-Beschreibung (wie in week-plan-apply.ts). */
export function buildSessionDescription(s: CalSession): string {
  const parts: string[] = [];
  if (s.exercises && s.exercises.length > 0) {
    parts.push("Uebungen:");
    for (const ex of s.exercises) {
      const intensity = ex.intensity ? ` · ${ex.intensity}` : "";
      const notes = ex.notes ? ` — ${ex.notes}` : "";
      parts.push(`• ${ex.name}: ${ex.sets} × ${ex.reps}${intensity}${notes}`);
    }
  }
  if (s.cardio) {
    const c = s.cardio;
    const lines: string[] = [];
    if (c.subType) lines.push(`Art: ${c.subType}`);
    if (c.distanceKm) lines.push(`Distanz: ${c.distanceKm} km`);
    if (c.durationMin) lines.push(`Dauer: ${c.durationMin} min`);
    if (c.zone) lines.push(`Zone: ${c.zone}`);
    if (c.hrTarget) lines.push(`HR-Ziel: ${c.hrTarget} bpm`);
    if (lines.length > 0) parts.push("Cardio:\n" + lines.map((l) => `• ${l}`).join("\n"));
  }
  const intensity: string[] = [];
  if (s.intensityStrength && s.intensityStrength > 0) intensity.push(`Kraft ${s.intensityStrength}/10`);
  if (s.intensityCardio && s.intensityCardio > 0) intensity.push(`Cardio ${s.intensityCardio}/10`);
  if (intensity.length > 0) parts.push(`Intensitaet: ${intensity.join(" · ")}`);
  if (s.reasoning) parts.push(`\nWarum:\n${s.reasoning}`);
  parts.push("\n— vom Coach generiert (Plan in Dashboard /health/wochenplan)");
  return parts.join("\n");
}

/** Access-Token des privaten Google-Accounts (fuer Kalender-Schreibzugriff). */
export async function getPrimaryAccessToken(userId: string): Promise<string> {
  // Nur einen tatsaechlich verbundenen Account (mit Refresh-Token) — sonst
  // koennte ein leerer Platzhalter-Account den echten verdecken.
  const acc = await prisma.googleAccount.findFirst({
    where: { userId, kind: "PRIVATE", refreshToken: { not: "" } },
  });
  if (!acc?.refreshToken) throw new Error("privater Google-Account nicht verbunden");
  return getAccessToken(acc.refreshToken);
}

/**
 * Findet die Event-ID eines coach_managed-Events an einem Tag anhand Titel +
 * (optional) Startzeit. Gibt undefined zurueck, wenn nicht eindeutig gefunden.
 */
export async function findCoachEventId(
  token: string,
  dateKey: string,
  title: string,
  startHm?: string,
): Promise<string | undefined> {
  const list = await calendarEventsList(token, "primary", {
    timeMin: new Date(dateKey + "T00:00:00Z").toISOString(),
    timeMax: new Date(dateKey + "T23:59:59Z").toISOString(),
    privateExtendedProperty: "coach_managed=true",
    singleEvents: true,
    maxResults: 50,
  });
  const items = (list.items ?? []) as Array<{ id?: string; summary?: string; start?: { dateTime?: string } }>;
  const candidates = items.filter((ev) => ev.summary === `[Coach] ${title}`);
  const match = startHm
    ? candidates.find((ev) => (ev.start?.dateTime ?? "").slice(11, 16) === startHm) ??
      (candidates.length === 1 ? candidates[0] : undefined)
    : (candidates.length === 1 ? candidates[0] : undefined);
  return match?.id;
}
