/**
 * Schreib-Endpoints fuer echte Google-Kalender-Events (Kalender-Ansicht):
 *   PATCH  → Verschieben/Bearbeiten (Titel, Start, Ende)
 *   DELETE → Loeschen
 *   POST   → Neu anlegen (Klick auf freie Fläche)
 *
 * Anders als /api/coach/week-plan/* wirken diese direkt auf beliebige Events im
 * angegebenen Kalender — nicht auf den Wochenplan-Draft.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import {
  getAccessToken,
  calendarEventGet,
  calendarEventPatch,
  calendarEventDelete,
  calendarEventInsert,
} from "@/lib/api/google-fetch";
import { CATEGORY_META } from "@/lib/calendar/categories";

export const dynamic = "force-dynamic";

const CATEGORY_ENUM = z.enum(["training", "private", "work", "other"]);

const TZ = process.env.TZ || "Europe/Vienna";

/** Access-Token + Schreibrecht-Check fuer den Account (per E-Mail des aktuellen Users). */
async function tokenForAccount(userId: string, accountEmail: string): Promise<string> {
  const acc = await prisma.googleAccount.findFirst({
    where: { userId, email: accountEmail, refreshToken: { not: "" } },
  });
  if (!acc?.refreshToken) throw new Error("Google-Account nicht verbunden.");
  const hasWrite = (acc.scopes ?? []).some(
    (s) => s === "https://www.googleapis.com/auth/calendar.events" || s === "https://www.googleapis.com/auth/calendar",
  );
  if (!hasWrite) throw new Error("Kein Schreibrecht — Account in /settings neu verbinden.");
  return getAccessToken(acc.refreshToken);
}

// ------- PATCH: verschieben / bearbeiten -------
const patchSchema = z.object({
  accountEmail: z.string().email(),
  calendarId: z.string().min(1),
  eventId: z.string().min(1),
  title: z.string().min(1).max(200).optional(),
  startISO: z.string().datetime().optional(),
  endISO: z.string().datetime().optional(),
  category: CATEGORY_ENUM.optional(),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  const body = patchSchema.parse(await req.json());
  try {
    const token = await tokenForAccount(user.id, body.accountEmail);
    const patch: Record<string, unknown> = {};
    if (body.title) patch.summary = body.title;
    if (body.startISO) patch.start = { dateTime: body.startISO, timeZone: TZ };
    if (body.endISO) patch.end = { dateTime: body.endISO, timeZone: TZ };
    if (body.category) {
      // Bestehende private-Properties (z.B. coach_managed) lesen und mergen, damit
      // ein Patch der Kategorie sie nicht ueberschreibt.
      let priv: Record<string, string> = {};
      try {
        const existing = await calendarEventGet(token, body.calendarId, body.eventId);
        priv = { ...(existing.extendedProperties?.private ?? {}) };
      } catch { /* Event evtl. gerade erst angelegt — dann nur category setzen */ }
      priv.category = body.category;
      patch.extendedProperties = { private: priv };
      patch.colorId = CATEGORY_META[body.category].colorId;
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "Nichts zu aendern." }, { status: 400 });
    }
    await calendarEventPatch(token, body.calendarId, body.eventId, patch);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}

// ------- DELETE: loeschen -------
const deleteSchema = z.object({
  accountEmail: z.string().email(),
  calendarId: z.string().min(1),
  eventId: z.string().min(1),
});

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  const body = deleteSchema.parse(await req.json());
  try {
    const token = await tokenForAccount(user.id, body.accountEmail);
    await calendarEventDelete(token, body.calendarId, body.eventId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}

// ------- POST: neu anlegen -------
const createSchema = z.object({
  title: z.string().min(1).max(200),
  startISO: z.string().datetime(),
  endISO: z.string().datetime(),
  category: CATEGORY_ENUM.default("private"),
  accountEmail: z.string().email().optional(), // default: privater Account
  calendarId: z.string().min(1).optional(),    // default: "primary"
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const body = createSchema.parse(await req.json());
  try {
    // Ziel-Account: expliziter, sonst der private (Source of Truth).
    const acc = body.accountEmail
      ? await prisma.googleAccount.findFirst({ where: { userId: user.id, email: body.accountEmail, refreshToken: { not: "" } } })
      : await prisma.googleAccount.findFirst({ where: { userId: user.id, kind: "PRIVATE", refreshToken: { not: "" } } });
    if (!acc?.refreshToken) throw new Error("Kein verbundener Google-Account gefunden.");
    const token = await tokenForAccount(user.id, acc.email);

    const created = await calendarEventInsert(token, body.calendarId || "primary", {
      summary: body.title,
      start: { dateTime: body.startISO, timeZone: TZ },
      end: { dateTime: body.endISO, timeZone: TZ },
      extendedProperties: { private: { dashboard_created: "true", category: body.category } },
      colorId: CATEGORY_META[body.category].colorId,
      reminders: { useDefault: true },
    });
    return NextResponse.json({ ok: true, id: created.id, accountEmail: acc.email });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
