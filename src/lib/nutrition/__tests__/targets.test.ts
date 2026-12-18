import { describe, expect, it } from "vitest";
import { dayTarget, macrosFor, median, sessionKcal, sportOf, type Baseline, type Rates } from "../targets";

const rates: Rates = { kcalPerMin: { run: 13.7, ride: 10.3, strength: 5.9 }, minPerKm: { run: 5.5, ride: 2.2 }, strengthMin: 90 };
const base: Baseline = { bmr: 2276, neat: 400, weightKg: 79.4, surplusKcal: 250, proteinPerKg: 2, fatPerKg: 1 };

describe("nutrition targets", () => {
  it("erkennt Sportarten", () => {
    expect(sportOf({ type: "cardio", title: "Rad Intervalle", cardio: { subType: "ride" } })).toBe("ride");
    expect(sportOf({ type: "long_cardio", title: "Long Run Z2", cardio: { subType: "run" } })).toBe("run");
    expect(sportOf({ type: "strength", title: "Oberkörper Hypertrophie" })).toBe("strength");
    expect(sportOf({ type: "mobility", title: "Mobility" })).toBeNull();
  });

  it("schätzt Einheiten aus Dauer, Distanz oder typischer Kraftdauer", () => {
    expect(sessionKcal({ type: "cardio", cardio: { subType: "ride", durationMin: 60 } }, rates)).toEqual({ kcal: 618, minutes: 60 });
    expect(sessionKcal({ type: "long_cardio", title: "Long Run", cardio: { subType: "run", distanceKm: 14 } }, rates)).toEqual({ kcal: 1055, minutes: 77 });
    expect(sessionKcal({ type: "strength", title: "Unterkörper" }, rates)).toEqual({ kcal: 531, minutes: 90 });
    expect(sessionKcal({ type: "mobility" }, rates)).toEqual({ kcal: 0, minutes: 0 });
    expect(sessionKcal({ type: "cardio", title: "Rad", cardio: { subType: "ride" } }, rates)).toBeNull();
  });

  it("berechnet Makros: Protein/Fett fix pro kg, Kohlenhydrate als Rest", () => {
    const m = macrosFor(3000, base);
    expect(m).toEqual({ kcal: 3000, protein: 159, fat: 79, carbs: 413 });
  });

  it("Trainingstag hat mehr Kohlenhydrate als Ruhetag, Protein gleich", () => {
    const rest = dayTarget(0, base);
    const hard = dayTarget(1100, base);
    expect(rest.kcal).toBe(2926);
    expect(hard.kcal).toBe(4026);
    expect(hard.protein).toBe(rest.protein);
    expect(hard.carbs - rest.carbs).toBe(275);
  });

  it("median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
