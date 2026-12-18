/**
 * Abgleich FH-Stundenplan (CIS-iCal-Link) -> Google-Kalender (primary).
 *
 * - Neue Lehrveranstaltungen werden eingetragen, geaenderte (Zeit/Raum/Titel)
 *   nachgezogen, ausgefallene (STATUS:CANCELLED oder aus dem Feed verschwunden)
 *   wieder geloescht.
 * - Angefasst werden NUR Termine, die dieser Abgleich selbst angelegt hat
 *   (extendedProperties.private.fhLv = "1"), und nur solche, die noch nicht
 *   vorbei sind. Eigene Termine und die Vergangenheit bleiben unberuehrt.
 * - Sicherungen: leerer/kaputter Feed loescht nichts; ungewoehnlich viele
 *   Loeschungen auf einmal werden ausgesetzt und als Warnung gemeldet.
 */
import { createHash } from "crypto";
import { prisma } from "@/lib/db/prisma";
import {
  calendarEventDelete,
  calendarEventInsert,
  calendarEventPatch,
  calendarEventsList,
  getAccessToken,
  type CalendarEventApi,
  type EventInsertBody,
} from "@/lib/api/google-fetch";
import { parseIcal, type IcalEvent } from "./ical";

const CALENDAR_ID = "primary";
/** Google-Farbe "Salbei" — passt zum Dashboard-Akzent, FH-Termine sind so sofort erkennbar */
const COLOR_ID = "2";
const HORIZON_DAYS = 180;
const FOOTER = "— automatisch aus deinem CIS-Stundenplan (Dashboard). Änderungen hier werden beim nächsten Abgleich überschrieben.";

export interface CalendarSyncResult {
  ok: boolean;
  at: string;
  feedEvents: number;
  inserted: number;
  updated: number;
  deleted: number;
  unchanged: number;
  warnings: string[];
  error?: string;
}

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

/** webcal:// -> https://, nur http(s) zulassen. */
export function normalizeIcalUrl(raw: string): string | null {
  const t = raw.trim().replace(/^webcals?:\/\//i, "https://");
  try {
    const u = new URL(t);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Ziel-Body + Signatur aus den Feed-Events bauen (Ausnahmen einer Serie als EXDATE am Master). */
export function buildDesired(events: IcalEvent[], now: number): Map<string, EventInsertBody & { sig: string }> {
  const horizon = now + HORIZON_DAYS * 86_400_000;
  const active = events.filter((e) => e.status !== "CANCELLED");

  // Ausnahmen (RECURRENCE-ID) aus der Serie herausnehmen, sie kommen als eigene Termine
  const overridesByUid = new Map<string, string[]>();
  for (const e of events) {
    if (e.recurrenceId) {
      const list = overridesByUid.get(e.uid) ?? [];
      list.push(e.recurrenceId);
      overridesByUid.set(e.uid, list);
    }
  }

  const out = new Map<string, EventInsertBody & { sig: string }>();
  for (const e of active) {
    const recurring = Boolean(e.recurrence?.some((r) => r.startsWith("RRULE")));
    if (!recurring && (e.end.ms < now || e.start.ms > horizon)) continue;
    if (recurring && e.start.ms > horizon) continue;

    let recurrence = e.recurrence;
    if (recurring && !e.recurrenceId) {
      const ex = overridesByUid.get(e.uid) ?? [];
      const tz = e.start.timeZone;
      recurrence = [
        ...(e.recurrence ?? []),
        ...ex.map((rid) => (tz && !rid.endsWith("Z") ? `EXDATE;TZID=${tz}:${rid}` : `EXDATE:${rid}`)),
      ];
    }

    const key = e.recurrenceId ? `${e.uid}|${e.recurrenceId}` : e.uid;
    // CIS-Titel haben doppelte/abschliessende Leerzeichen ("WDAY-ILV  HS_F0.01 - BSE-1  ")
    const tidy = (s: string) => s.replace(/[ \t]+/g, " ").trim();
    const time = (t: IcalEvent["start"]) =>
      t.date ? { date: t.date } : { dateTime: t.dateTime, ...(t.timeZone ? { timeZone: t.timeZone } : {}) };
    const body: EventInsertBody = {
      summary: tidy(e.summary),
      // "" statt undefined: sonst bliebe ein alter Raum beim Patch stehen
      location: tidy(e.location ?? ""),
      description: [e.description?.split("\n").map(tidy).join("\n"), FOOTER].filter(Boolean).join("\n\n"),
      start: time(e.start),
      end: time(e.end),
      ...(recurring && !e.recurrenceId ? { recurrence } : {}),
      colorId: COLOR_ID,
    };
    const sig = sha1(JSON.stringify([body.summary, body.location, body.description, body.start, body.end, body.recurrence ?? null]));
    const fhKey = sha1(key);
    out.set(fhKey, {
      ...body,
      extendedProperties: { private: { fhLv: "1", fhKey, fhSig: sig } },
      sig,
    });
  }
  return out;
}

/** Kleiner Pool: max. n Google-Calls gleichzeitig (Quota schonen, aber nicht ewig warten). */
async function pool<T>(items: T[], n: number, fn: (it: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

async function privateAccessToken(userId: string): Promise<string> {
  const acc = await prisma.googleAccount.findFirst({ where: { userId, kind: "PRIVATE", refreshToken: { not: "" } } });
  if (!acc) throw new Error("Privater Google-Account nicht verbunden (Einstellungen → Google verbinden).");
  const hasWrite = (acc.scopes ?? []).some((s) => s.endsWith("/auth/calendar.events") || s.endsWith("/auth/calendar"));
  if (!hasWrite) throw new Error("Kalender-Schreibrecht fehlt — privaten Google-Account in den Einstellungen neu verbinden.");
  try {
    return await getAccessToken(acc.refreshToken);
  } catch (err) {
    const m = (err as Error).message;
    throw new Error(/invalid_grant|revoked|expired/i.test(m)
      ? "Google-Verbindung abgelaufen — privaten Account in den Einstellungen neu verbinden."
      : `Google-Zugriff fehlgeschlagen: ${m}`);
  }
}

async function fetchFeed(url: string): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Dashboard Kalender-Abgleich)" }, signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`CIS-Kalender antwortet mit HTTP ${res.status}`);
    const text = await res.text();
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("Der Link liefert keinen iCal-Kalender (falscher Link oder Anmeldung nötig?)");
    return text;
  } finally {
    clearTimeout(t);
  }
}

/** Zeitpunkt (ms) eines Google-Events (dateTime oder ganztags date) */
function eventMs(t: CalendarEventApi["start"]): number | null {
  const v = t?.dateTime ?? t?.date;
  const ms = v ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/**
 * @param opts.icsText Inhalt einer hochgeladenen .ics-Datei statt des gespeicherten Links.
 *   Geloescht wird in jedem Fall nur innerhalb des Zeitraums, den der Feed/die Datei
 *   abdeckt — ein Export, der nur einen Monat enthaelt, raeumt den Rest nicht weg.
 */
export async function syncFhCalendar(userId: string, opts: { icsText?: string } = {}): Promise<CalendarSyncResult> {
  const at = new Date().toISOString();
  const result: CalendarSyncResult = { ok: false, at, feedEvents: 0, inserted: 0, updated: 0, deleted: 0, unchanged: 0, warnings: [] };
  try {
    let text = opts.icsText;
    if (text === undefined) {
      const state = await prisma.fhCalendar.findUnique({ where: { userId } });
      if (!state?.icalUrl) throw new Error("Kein CIS-Kalender-Link hinterlegt.");
      text = await fetchFeed(state.icalUrl);
    } else if (!/BEGIN:VCALENDAR/i.test(text)) {
      throw new Error("Die Datei ist kein iCal-Kalender (.ics).");
    }

    const events = parseIcal(text);
    result.feedEvents = events.length;
    const now = Date.now();
    const desired = buildDesired(events, now);
    // Abgedeckter Zeitraum (Serien: offen nach hinten)
    const rangeStart = events.length ? Math.min(...events.map((e) => e.start.ms)) : 0;
    const rangeEnd = events.some((e) => e.recurrence?.some((r) => r.startsWith("RRULE")))
      ? Infinity
      : events.length ? Math.max(...events.map((e) => e.end.ms)) : 0;

    const token = await privateAccessToken(userId);

    // Bestehende, vom Abgleich angelegte Termine ab jetzt holen (Serien als Master)
    const existing = new Map<string, CalendarEventApi>();
    const dupes: CalendarEventApi[] = [];
    let pageToken: string | undefined;
    do {
      const page = await calendarEventsList(token, CALENDAR_ID, {
        timeMin: new Date(now).toISOString(),
        privateExtendedProperty: "fhLv=1",
        maxResults: 2500,
        pageToken,
      });
      for (const ev of page.items ?? []) {
        const k = ev.extendedProperties?.private?.fhKey;
        if (!k || !ev.id) continue;
        if (existing.has(k)) dupes.push(ev);
        else existing.set(k, ev);
      }
      pageToken = page.nextPageToken;
    } while (pageToken);

    const toInsert: (EventInsertBody & { sig: string })[] = [];
    const toPatch: { id: string; body: EventInsertBody & { sig: string } }[] = [];
    for (const [k, body] of desired) {
      const ev = existing.get(k);
      if (!ev) toInsert.push(body);
      else if (ev.extendedProperties?.private?.fhSig !== body.sig) toPatch.push({ id: ev.id!, body });
      else result.unchanged++;
    }
    let toDelete = [...existing.entries()]
      .filter(([k, ev]) => {
        if (desired.has(k)) return false;
        const s = eventMs(ev.start);
        // Ausserhalb des abgedeckten Zeitraums nichts loeschen
        return s === null || (s >= rangeStart - 86_400_000 && s <= rangeEnd);
      })
      .map(([, ev]) => ev)
      .concat(dupes);

    // Sicherungen gegen versehentliches Leerraeumen
    if (desired.size === 0 && existing.size > 0) {
      result.warnings.push("Der Feed enthält keine kommenden Termine — nichts gelöscht (Semesterende oder Feed-Problem?).");
      toDelete = [];
    } else if (toDelete.length > 20 && toDelete.length > existing.size * 0.5) {
      result.warnings.push(`${toDelete.length} Termine würden auf einmal gelöscht — zur Sicherheit ausgesetzt. Prüf den Link; beim nächsten Abgleich ohne Auffälligkeit wird normal aufgeräumt.`);
      toDelete = [];
    }

    const strip = ({ sig: _sig, ...b }: EventInsertBody & { sig: string }) => b;
    const fail = (what: string) => (err: unknown) => {
      if (result.warnings.length < 10) result.warnings.push(`${what}: ${(err as Error).message.slice(0, 160)}`);
    };
    await pool(toInsert, 4, (b) => calendarEventInsert(token, CALENDAR_ID, strip(b)).then(() => { result.inserted++; }, fail(`Eintragen „${b.summary}“`)));
    await pool(toPatch, 4, (p) => calendarEventPatch(token, CALENDAR_ID, p.id, strip(p.body)).then(() => { result.updated++; }, fail(`Ändern „${p.body.summary}“`)));
    await pool(toDelete, 4, (ev) => calendarEventDelete(token, CALENDAR_ID, ev.id!).then(() => { result.deleted++; }, (err) => {
      // 410 = schon geloescht (z. B. am Handy) — zaehlt als erledigt
      if ((err as { status?: number }).status === 410) result.deleted++;
      else fail(`Löschen „${ev.summary}“`)(err);
    }));

    result.ok = true;
  } catch (err) {
    result.error = (err as Error).message;
  }

  await prisma.fhCalendar.upsert({
    where: { userId },
    update: { lastSync: result as unknown as object },
    create: { userId, lastSync: result as unknown as object },
  });
  return result;
}
