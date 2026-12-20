import { describe, expect, it } from "vitest";
import { capAutoByPlan, planMaxLevel, resolveRecommendation, type AutoRec, type CoachRec } from "../effective-recommendation";

const autoHard: AutoRec = { level: "hard", headline: "Hart trainieren", reason: ["Recovery gut"] };
const coach: CoachRec = { level: "easy", headline: "Test-Einheit, nicht ans Limit", focus: "40 min locker", reasons: ["8 Tage Pause nach Infekt"], reminders: [] };
const planEasy = { sessions: [{ title: "Rad locker Z2", type: "cardio", hard: false }], coachNote: "Heute locker." };
const planHard = { sessions: [{ title: "Laufen Schwelle", type: "cardio", hard: true }] };
const planRest = { sessions: [{ title: "Mobility", type: "mobility" }] };

describe("effektive Tagesempfehlung", () => {
  it("Coach-Eintrag vorhanden -> wird verwendet, source coach, Auto als autoSuggestion", () => {
    const r = resolveRecommendation("today", autoHard, coach, planHard);
    expect(r.source).toBe("coach");
    expect(r.level).toBe("easy");
    expect(r.headline).toBe("Test-Einheit, nicht ans Limit");
    expect(r.reason).toEqual(["8 Tage Pause nach Infekt"]);
    expect(r.autoSuggestion.level).toBe("hard");
  });

  it("kein Eintrag -> Auto, source auto", () => {
    const r = resolveRecommendation("today", autoHard, null, planHard);
    expect(r.source).toBe("auto");
    expect(r.level).toBe("hard");
  });

  it("Plan ohne hard-Einheit -> Auto gekappt auf moderate, Ruhetag auf easy", () => {
    expect(planMaxLevel(planEasy)).toBe("moderate");
    expect(planMaxLevel(planRest)).toBe("easy");
    expect(planMaxLevel(null)).toBeNull();
    const capped = capAutoByPlan(autoHard, planEasy, "tomorrow");
    expect(capped.level).toBe("moderate");
    expect(capped.headline).toBe("Morgen: Moderates Training");
    expect(capped.focus).toBe("Laut Wochenplan: Rad locker Z2");
    expect(capAutoByPlan(autoHard, planRest, "today").level).toBe("easy");
    expect(capAutoByPlan({ level: "easy", headline: "Locker" }, planEasy, "today").level).toBe("easy");
    expect(capAutoByPlan(autoHard, null, "today").level).toBe("hard");
  });

  it("clear (kein Coach-Eintrag mehr) -> wieder Auto, coachNote des Plans wird mitgegeben", () => {
    const before = resolveRecommendation("today", autoHard, coach, planEasy);
    expect(before.source).toBe("coach");
    const after = resolveRecommendation("today", autoHard, null, planEasy);
    expect(after.source).toBe("auto");
    expect(after.level).toBe("moderate");
    expect(after.coachNote).toBe("Heute locker.");
  });
});
