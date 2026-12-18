/**
 * Schlanker iCalendar-Parser (RFC 5545) fuer den CIS-LV-Plan-Export.
 * Liest nur VEVENTs mit den Feldern, die fuer den Kalender-Abgleich gebraucht
 * werden. Zeiten bleiben als Wandzeit + Zeitzone erhalten (Google rechnet selbst
 * um); fuer Vergleiche/Zeitfenster gibt es zusaetzlich einen UTC-Zeitstempel.
 */

export const DEFAULT_TZ = "Europe/Vienna";

export interface IcalTime {
  /** Ganztags: "YYYY-MM-DD" */
  date?: string;
  /** Mit Uhrzeit: "YYYY-MM-DDTHH:MM:SS" (Wandzeit in timeZone) oder mit "Z" (UTC) */
  dateTime?: string;
  timeZone?: string;
  /** Absoluter Zeitpunkt in ms (UTC) fuer Vergleiche */
  ms: number;
}

export interface IcalEvent {
  uid: string;
  /** RECURRENCE-ID als Rohwert, falls das Event eine Ausnahme einer Serie ist */
  recurrenceId?: string;
  summary: string;
  description?: string;
  location?: string;
  status?: string;
  start: IcalTime;
  end: IcalTime;
  /** RRULE/EXDATE/RDATE-Zeilen fuer Google ("RRULE:FREQ=WEEKLY;...") */
  recurrence?: string[];
}

/** Gefaltete Zeilen zusammenfuegen (Fortsetzung beginnt mit Leerzeichen/Tab). */
function unfold(text: string): string[] {
  const raw = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length) out[out.length - 1] += line.slice(1);
    else if (line.length) out.push(line);
  }
  return out;
}

function unescapeText(v: string): string {
  return v.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}

interface Prop { name: string; params: Record<string, string>; value: string }

function parseLine(line: string): Prop | null {
  // Name und Parameter enden am ersten ":" ausserhalb von Anfuehrungszeichen
  let inQuote = false;
  let idx = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ":" && !inQuote) { idx = i; break; }
  }
  if (idx < 0) return null;
  const head = line.slice(0, idx);
  const value = line.slice(idx + 1);
  const [name, ...paramParts] = head.split(";");
  const params: Record<string, string> = {};
  for (const p of paramParts) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value };
}

/** Offset (ms) einer IANA-Zeitzone zu einem UTC-Zeitpunkt. */
function tzOffsetMs(utcMs: number, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const parts = Object.fromEntries(dtf.formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - utcMs;
}

/** Wandzeit in einer Zeitzone -> UTC-ms (zwei Iterationen fangen die Sommerzeit-Grenze ab). */
export function wallToUtcMs(y: number, mo: number, d: number, h: number, mi: number, s: number, timeZone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let ms = guess - tzOffsetMs(guess, timeZone);
  ms = guess - tzOffsetMs(ms, timeZone);
  return ms;
}

function validTz(tz: string | undefined): string | undefined {
  if (!tz) return undefined;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz; } catch { return undefined; }
}

function parseTime(p: Prop, fallbackTz: string): IcalTime | null {
  const v = p.value.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dateOnly || p.params.VALUE === "DATE") {
    const m = dateOnly ?? /^(\d{4})(\d{2})(\d{2})/.exec(v);
    if (!m) return null;
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    return { date, ms: wallToUtcMs(+m[1], +m[2], +m[3], 0, 0, 0, fallbackTz) };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "00"];
  const wall = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
  if (m[7] === "Z") {
    return { dateTime: `${wall}Z`, ms: Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) };
  }
  // TZID aus dem Feed (Windows-Namen wie "W. Europe Standard Time" fallen auf Wien zurueck)
  const tz = validTz(p.params.TZID) ?? fallbackTz;
  return { dateTime: wall, timeZone: tz, ms: wallToUtcMs(+y, +mo, +d, +h, +mi, +s, tz) };
}

export function parseIcal(text: string, fallbackTz = DEFAULT_TZ): IcalEvent[] {
  const lines = unfold(text);
  const events: IcalEvent[] = [];
  let cur: Partial<IcalEvent> & { recurrence?: string[] } | null = null;
  let depth = 0; // verschachtelte Bloecke (VALARM) im VEVENT ignorieren

  for (const line of lines) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === "BEGIN") {
      if (p.value.toUpperCase() === "VEVENT" && !cur) { cur = {}; depth = 0; }
      else if (cur) depth++;
      continue;
    }
    if (p.name === "END") {
      if (cur && depth > 0) { depth--; continue; }
      if (p.value.toUpperCase() === "VEVENT" && cur) {
        if (cur.uid && cur.start) {
          let end = cur.end;
          if (!end) {
            // Ohne DTEND: Ganztags = 1 Tag, sonst 0 Minuten -> 1 h als sinnvoller Default
            end = cur.start.date
              ? { date: cur.start.date, ms: cur.start.ms + 86_400_000 }
              : { ...cur.start, ms: cur.start.ms + 3_600_000 };
          }
          events.push({
            uid: cur.uid,
            recurrenceId: cur.recurrenceId,
            summary: cur.summary ?? "(ohne Titel)",
            description: cur.description,
            location: cur.location,
            status: cur.status,
            start: cur.start,
            end,
            recurrence: cur.recurrence?.length ? cur.recurrence : undefined,
          });
        }
        cur = null;
      }
      continue;
    }
    if (!cur || depth > 0) continue;
    switch (p.name) {
      case "UID": cur.uid = p.value.trim(); break;
      case "SUMMARY": cur.summary = unescapeText(p.value).trim(); break;
      case "DESCRIPTION": cur.description = unescapeText(p.value).trim(); break;
      case "LOCATION": cur.location = unescapeText(p.value).trim(); break;
      case "STATUS": cur.status = p.value.trim().toUpperCase(); break;
      case "RECURRENCE-ID": cur.recurrenceId = p.value.trim(); break;
      case "DTSTART": { const t = parseTime(p, fallbackTz); if (t) cur.start = t; break; }
      case "DTEND": { const t = parseTime(p, fallbackTz); if (t) cur.end = t; break; }
      case "RRULE":
      case "EXDATE":
      case "RDATE":
        (cur.recurrence ??= []).push(line.trim());
        break;
    }
  }
  return events;
}
