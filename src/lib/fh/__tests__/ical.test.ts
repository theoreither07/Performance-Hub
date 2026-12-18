import { describe, expect, it } from "vitest";
import { parseIcal, wallToUtcMs } from "../ical";

const FEED = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:lv-123@cis",
  "SUMMARY:MAES1 ILV\\, Gruppe A",
  "LOCATION:UEB B2.01",
  "DESCRIPTION:Lektor: Waldmann\\nMathematik fuer",
  "  Engineering Science 1",
  "DTSTART;TZID=Europe/Vienna:20261218T081500",
  "DTEND;TZID=Europe/Vienna:20261218T095500",
  "BEGIN:VALARM",
  "ACTION:DISPLAY",
  "SUMMARY:sollte ignoriert werden",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:lv-456@cis",
  "SUMMARY:Entfaellt",
  "STATUS:CANCELLED",
  "DTSTART:20260710T060000Z",
  "DTEND:20260710T073000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:ganztag@cis",
  "SUMMARY:Lehrveranstaltungsfreie Zeit",
  "DTSTART;VALUE=DATE:20261224",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "SUMMARY:ohne UID wird uebersprungen",
  "DTSTART:20261218T081500",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("parseIcal", () => {
  const events = parseIcal(FEED);

  it("liest nur gueltige VEVENTs", () => {
    expect(events.map((e) => e.uid)).toEqual(["lv-123@cis", "lv-456@cis", "ganztag@cis"]);
  });

  it("entfaltet Zeilen, entschluesselt Text und ignoriert VALARM", () => {
    const e = events[0];
    expect(e.summary).toBe("MAES1 ILV, Gruppe A");
    expect(e.description).toBe("Lektor: Waldmann\nMathematik fuer Engineering Science 1");
    expect(e.location).toBe("UEB B2.01");
  });

  it("behaelt Wandzeit + Zeitzone und rechnet den UTC-Zeitpunkt richtig (Winter, +01:00)", () => {
    const e = events[0];
    expect(e.start.dateTime).toBe("2026-12-18T08:15:00");
    expect(e.start.timeZone).toBe("Europe/Vienna");
    expect(new Date(e.start.ms).toISOString()).toBe("2026-12-18T07:15:00.000Z");
  });

  it("erkennt UTC-Zeiten und den Status CANCELLED", () => {
    const e = events[1];
    expect(e.start.dateTime).toBe("2026-07-10T06:00:00Z");
    expect(e.status).toBe("CANCELLED");
  });

  it("Ganztags ohne DTEND dauert einen Tag", () => {
    const e = events[2];
    expect(e.start.date).toBe("2026-12-24");
    expect(e.end.ms - e.start.ms).toBe(86_400_000);
  });
});

describe("wallToUtcMs", () => {
  it("beachtet die Sommerzeit in Wien (+02:00)", () => {
    expect(new Date(wallToUtcMs(2026, 7, 10, 8, 0, 0, "Europe/Vienna")).toISOString()).toBe("2026-07-10T06:00:00.000Z");
  });
});
