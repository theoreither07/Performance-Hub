import { describe, expect, it, vi } from "vitest";

// buildDesired braucht keine DB/Google — die Module trotzdem stubben, damit der Import nichts initialisiert
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/api/google-fetch", () => ({}));

import { buildDesired, normalizeIcalUrl } from "../calendar-sync";
import { parseIcal } from "../ical";

const NOW = Date.parse("2026-12-18T07:00:00Z");

const feed = (extra: string[] = []) => parseIcal([
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT", "UID:a", "SUMMARY:Mathe", "LOCATION:B2.01",
  "DTSTART;TZID=Europe/Vienna:20261218T101500", "DTEND;TZID=Europe/Vienna:20261218T115500", "END:VEVENT",
  "BEGIN:VEVENT", "UID:vergangen", "SUMMARY:Alt",
  "DTSTART;TZID=Europe/Vienna:20261201T101500", "DTEND;TZID=Europe/Vienna:20261201T115500", "END:VEVENT",
  "BEGIN:VEVENT", "UID:abgesagt", "SUMMARY:Physik", "STATUS:CANCELLED",
  "DTSTART;TZID=Europe/Vienna:20261219T101500", "DTEND;TZID=Europe/Vienna:20261219T115500", "END:VEVENT",
  ...extra,
  "END:VCALENDAR",
].join("\n"));

describe("buildDesired", () => {
  it("nimmt kommende Termine, laesst Vergangenes und Abgesagtes weg", () => {
    const d = buildDesired(feed(), NOW);
    expect([...d.values()].map((b) => b.summary)).toEqual(["Mathe"]);
  });

  it("markiert Termine fuer den Abgleich und behaelt Wandzeit + Zeitzone", () => {
    const [b] = [...buildDesired(feed(), NOW).values()];
    expect(b.extendedProperties?.private?.fhLv).toBe("1");
    expect(b.start).toEqual({ dateTime: "2026-12-18T10:15:00", timeZone: "Europe/Vienna" });
    expect(b.location).toBe("B2.01");
  });

  it("Verschiebung aendert die Signatur, gleicher Termin behaelt den Schluessel", () => {
    const before = [...buildDesired(feed(), NOW).entries()][0];
    const moved = parseIcal([
      "BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:a", "SUMMARY:Mathe", "LOCATION:B2.01",
      "DTSTART;TZID=Europe/Vienna:20261218T131500", "DTEND;TZID=Europe/Vienna:20261218T145500",
      "END:VEVENT", "END:VCALENDAR",
    ].join("\n"));
    const after = [...buildDesired(moved, NOW).entries()][0];
    expect(after[0]).toBe(before[0]);
    expect(after[1].sig).not.toBe(before[1].sig);
  });

  it("Serien-Ausnahmen werden als EXDATE am Master eingetragen", () => {
    const d = buildDesired(parseIcal([
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT", "UID:s", "SUMMARY:GDP", "RRULE:FREQ=WEEKLY;COUNT=10",
      "DTSTART;TZID=Europe/Vienna:20261217T125000", "DTEND;TZID=Europe/Vienna:20261217T142000", "END:VEVENT",
      "BEGIN:VEVENT", "UID:s", "RECURRENCE-ID;TZID=Europe/Vienna:20261224T125000", "SUMMARY:GDP (verlegt)",
      "DTSTART;TZID=Europe/Vienna:20261223T125000", "DTEND;TZID=Europe/Vienna:20261223T142000", "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n")), NOW);
    const master = [...d.values()].find((b) => b.summary === "GDP");
    expect(master?.recurrence).toEqual(["RRULE:FREQ=WEEKLY;COUNT=10", "EXDATE;TZID=Europe/Vienna:20261224T125000"]);
    expect([...d.values()].some((b) => b.summary === "GDP (verlegt)")).toBe(true);
  });
});

describe("normalizeIcalUrl", () => {
  it("wandelt webcal in https und lehnt Fremdes ab", () => {
    expect(normalizeIcalUrl("webcal://cis.example.at/ical.php?t=1")).toBe("https://cis.example.at/ical.php?t=1");
    expect(normalizeIcalUrl("ftp://x")).toBeNull();
    expect(normalizeIcalUrl("kein link")).toBeNull();
  });
});
