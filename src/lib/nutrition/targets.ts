/**
 * Ernaehrungsziel pro Tag, abgeleitet aus den EIGENEN Daten:
 *   Ziel-kcal = Grundumsatz (Garmin calories_bmr, Median 14 volle Tage)
 *             + Alltagsbewegung (Garmin calories_active minus Workout-kcal, Median 28 Tage)
 *             + geplante Einheiten (persoenliche kcal/min je Sportart aus 90 Tagen x Dauer)
 *             + Ziel-Anpassung (Default +250 kcal: Winter-Muskelaufbau; einstellbar)
 * Makros: Protein 2,0 g/kg, Fett 1,0 g/kg, Kohlenhydrate = Rest (steigen mit dem Training).
 * Rueckblick: dasselbe mit den TATSAECHLICHEN Workout-kcal des Tages, gegen die MFP-Zufuhr.
 */

export type Sport = "run" | "ride" | "strength" | "other";

export interface Rates {
  /** kcal pro Minute je Sportart (aus der eigenen Historie) */
  kcalPerMin: Partial<Record<Sport, number>>;
  /** min pro km (Lauf/Rad), um Distanz-Vorgaben in Dauer umzurechnen */
  minPerKm: Partial<Record<"run" | "ride", number>>;
  /** typische Dauer einer Krafteinheit in min */
  strengthMin: number | null;
}

export interface Baseline {
  bmr: number;
  neat: number;
  weightKg: number;
  surplusKcal: number;
  proteinPerKg: number;
  fatPerKg: number;
}

export interface PlannedSessionLike {
  type?: string;
  title?: string;
  cardio?: { subType?: string; distanceKm?: number; durationMin?: number } | null;
}

export interface Macros { kcal: number; protein: number; carbs: number; fat: number }

export function sportOf(s: PlannedSessionLike): Sport | null {
  const type = (s.type ?? "").toLowerCase();
  if (type === "mobility" || type === "rest") return null;
  if (type === "strength") return "strength";
  const t = `${s.cardio?.subType ?? ""} ${s.title ?? ""}`.toLowerCase();
  if (/brick|koppel/.test(t)) return "ride";
  if (/ride|cycl|bike|rad\b|rad |ausfahrt|ergometer/.test(t)) return "ride";
  if (/run|lauf/.test(t)) return "run";
  return "other";
}

/** Geschaetzte kcal einer geplanten Einheit; null = nicht schaetzbar (fehlende Daten). */
export function sessionKcal(s: PlannedSessionLike, rates: Rates): { kcal: number; minutes: number } | null {
  const sport = sportOf(s);
  if (!sport) return { kcal: 0, minutes: 0 };
  const rate = rates.kcalPerMin[sport];
  if (!rate) return null;
  let minutes = s.cardio?.durationMin ?? null;
  if (!minutes && s.cardio?.distanceKm && (sport === "run" || sport === "ride")) {
    const pace = rates.minPerKm[sport];
    if (pace) minutes = s.cardio.distanceKm * pace;
  }
  if (!minutes && sport === "strength") minutes = rates.strengthMin;
  if (!minutes) return null;
  return { kcal: Math.round(rate * minutes), minutes: Math.round(minutes) };
}

export function macrosFor(totalKcal: number, b: Baseline): Macros {
  const protein = Math.round(b.weightKg * b.proteinPerKg);
  const fat = Math.round(b.weightKg * b.fatPerKg);
  const carbs = Math.max(0, Math.round((totalKcal - protein * 4 - fat * 9) / 4));
  return { kcal: Math.round(totalKcal), protein, carbs, fat };
}

/** Tagesziel aus Grundbedarf + Trainings-kcal. */
export function dayTarget(trainingKcal: number, b: Baseline): Macros {
  return macrosFor(b.bmr + b.neat + trainingKcal + b.surplusKcal, b);
}

export function median(xs: number[]): number | null {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, z) => a - z);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
