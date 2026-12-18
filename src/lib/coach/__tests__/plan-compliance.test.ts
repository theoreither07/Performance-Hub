import { describe, expect, it } from "vitest";
import { computeCompliance, sessionSport, workoutSport } from "../plan-compliance";

const run = (title: string, km?: number) => ({ type: "cardio", title, cardio: { subType: "run", distanceKm: km } });
const ride = (title: string, min?: number) => ({ type: "cardio", title, cardio: { subType: "ride", durationMin: min } });
const gym = (title: string) => ({ type: "strength", title });

describe("sessionSport / workoutSport", () => {
  it("erkennt Sportarten", () => {
    expect(sessionSport(run("Laufen locker Z2"))).toBe("run");
    expect(sessionSport(ride("Rad lang Z2"))).toBe("ride");
    expect(sessionSport(gym("Oberkörper Hypertrophie"))).toBe("strength");
    expect(sessionSport({ type: "mobility", title: "Mobility" })).toBeNull();
    expect(workoutSport("running")).toBe("run");
    expect(workoutSport("indoor_cycling")).toBe("ride");
    expect(workoutSport("strength")).toBe("strength");
  });
});

describe("computeCompliance", () => {
  const days = [
    { date: "2026-12-21", sessions: [gym("Unterkörper Hypertrophie"), ride("Rad locker Z2", 60)] },
    { date: "2026-12-22", sessions: [run("Laufen locker Z2", 9)] },
    { date: "2026-12-23", sessions: [{ type: "mobility", title: "Mobility" }] },
    { date: "2026-12-24", sessions: [run("Laufen Schwelle")] },
    { date: "2026-12-25", sessions: [ride("Rad lang Z2", 120)] },
  ];

  it("ordnet erledigt, teilweise, verschoben, verpasst und offen zu", () => {
    const workouts = [
      { id: "a", date: "2026-12-21", type: "strength", durationSec: 4800 },
      { id: "b", date: "2026-12-21", type: "cycling", durationSec: 3000 },          // 50 von 60 min -> ok
      { id: "c", date: "2026-12-23", type: "running", durationSec: 2400, distanceM: 5000 }, // Lauf Di auf Mi verschoben, kurz
      { id: "d", date: "2026-12-23", type: "walking", durationSec: 1800 },
    ];
    const r = computeCompliance(days, workouts, "2026-12-24");
    const st = Object.fromEntries(r.sessions.map((s) => [`${s.date}#${s.index}`, s.status]));
    expect(st["2026-12-21#0"]).toBe("done");
    expect(st["2026-12-21#1"]).toBe("done");
    expect(st["2026-12-22#0"]).toBe("moved");
    expect(st["2026-12-23#0"]).toBe("na");
    expect(st["2026-12-24#0"]).toBe("open");
    expect(st["2026-12-25#0"]).toBe("upcoming");
    expect(r.due).toBe(3);
    expect(r.completed).toBe(3);
    expect(r.pct).toBe(100);
    expect(r.extra.map((e) => e.type)).toEqual(["walking"]);
  });

  it("markiert deutlich kürzere Einheiten als teilweise und fehlende als verpasst", () => {
    const workouts = [{ id: "x", date: "2026-12-22", type: "running", durationSec: 1800, distanceM: 5000 }];
    const r = computeCompliance(days, workouts, "2026-12-23");
    const byKey = Object.fromEntries(r.sessions.map((s) => [`${s.date}#${s.index}`, s]));
    expect(byKey["2026-12-22#0"].status).toBe("partial");
    expect(byKey["2026-12-22#0"].note).toBe("5.0 statt 9 km");
    expect(byKey["2026-12-21#0"].status).toBe("missed");
    expect(byKey["2026-12-21#1"].status).toBe("missed");
    expect(r.missed).toBe(2);
    expect(r.pct).toBe(33);
  });

  it("verbraucht ein Workout nur einmal", () => {
    const d2 = [{ date: "2026-12-21", sessions: [run("Lauf 1"), run("Lauf 2")] }];
    const r = computeCompliance(d2, [{ id: "r", date: "2026-12-21", type: "running", durationSec: 3600 }], "2026-12-22");
    expect(r.sessions.map((s) => s.status)).toEqual(["done", "missed"]);
  });
});
