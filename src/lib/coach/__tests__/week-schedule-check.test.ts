import { describe, expect, it } from "vitest";
import { checkWeekSchedule } from "../week-schedule-check";
import type { WeekDraftPlan } from "@/lib/ai/week-plan-draft-prompt";

type S = Record<string, unknown>;
function plan(days: Array<[string, string, S[]]>): WeekDraftPlan {
  return {
    weekFocus: "", volumeAdjustPct: 0, weekReasoning: "", openQuestions: [],
    days: days.map(([date, dow, sessions]) => ({ date, dow, dayFocus: "", sessions })) as unknown as WeekDraftPlan["days"],
  };
}
const legs = { type: "strength", title: "Unterkörper Hypertrophie", heavyLegs: true };
const runInt = { type: "cardio", title: "Laufen Intervalle", hard: true, cardio: { subType: "run" } };
const rideThr = { type: "cardio", title: "Rad Schwelle", hard: true, cardio: { subType: "ride" } };
const opts = { today: "2026-12-21", requireIntensity: true };

describe("checkWeekSchedule", () => {
  it("akzeptiert einen regelkonformen Plan", () => {
    const p = plan([
      ["2026-12-21", "Mo", [legs]],
      ["2026-12-22", "Di", []],
      ["2026-12-23", "Mi", [runInt]],
      ["2026-12-25", "Fr", [rideThr]],
    ]);
    expect(checkWeekSchedule(p, opts)).toEqual([]);
  });

  it("meldet Beintag am Tag vor einer intensiven Einheit", () => {
    const p = plan([
      ["2026-12-21", "Mo", [legs]],
      ["2026-12-22", "Di", [runInt]],
      ["2026-12-24", "Do", [rideThr]],
    ]);
    expect(checkWeekSchedule(p, opts)).toHaveLength(1);
    expect(checkWeekSchedule(p, opts)[0]).toMatch(/direkt vor/);
  });

  it("meldet Beintag am selben Tag wie eine intensive Einheit", () => {
    const p = plan([
      ["2026-12-21", "Mo", [legs, runInt]],
      ["2026-12-24", "Do", [rideThr]],
    ]);
    expect(checkWeekSchedule(p, opts)[0]).toMatch(/selben Tag/);
  });

  it("meldet fehlende intensive Einheiten", () => {
    const p = plan([["2026-12-21", "Mo", [legs]]]);
    expect(checkWeekSchedule(p, opts)).toHaveLength(2);
    expect(checkWeekSchedule(p, { ...opts, requireIntensity: false })).toEqual([]);
  });

  it("ignoriert vergangene Tage", () => {
    const p = plan([
      ["2026-12-21", "Mo", [legs]],
      ["2026-12-22", "Di", [runInt]],
      ["2026-12-24", "Do", [rideThr]],
    ]);
    expect(checkWeekSchedule(p, { today: "2026-12-22", requireIntensity: false })).toEqual([]);
  });
});
