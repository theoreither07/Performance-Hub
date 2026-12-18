/**
 * Ernaehrungsplan einer Woche: Ziel pro Tag nach Trainingsplan + Zufuhr (MFP) + Rueckblick-Statistik.
 * Nutzt nur eigene Daten (Garmin, Workouts, MFP, Gewicht). Fehlt etwas, wird es benannt statt geschaetzt.
 */
import { prisma } from "@/lib/db/prisma";
import { dayTarget, macrosFor, median, sessionKcal, type Baseline, type Macros, type PlannedSessionLike, type Rates, type Sport } from "./targets";

const DOW = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const HIT_TOLERANCE = 0.1; // ±10 % gilt als "getroffen"
const INCOMPLETE_KCAL = 1000; // darunter: Tag vermutlich nicht vollstaendig eingetragen

export interface NutritionSettings { surplusKcal: number; proteinPerKg: number; fatPerKg: number }
const DEFAULTS: NutritionSettings = { surplusKcal: 75, proteinPerKg: 2.0, fatPerKg: 1.0 }; // User: 50-100 kcal ueber Erhalt

export interface NutritionPlanDay {
  date: string;
  dow: string;
  sessions: Array<{ title: string; kcal: number | null; minutes: number | null }>;
  /** Geschaetzte Trainings-kcal laut Plan (nur Info) */
  trainingKcal: number;
  trainingSource: "actual" | "plan" | "none";
  /** Aktive kcal, die ins Ziel eingehen: Garmin calories_active (vergangen/heute) oder Prognose */
  activeKcal: number;
  activeSource: "garmin" | "forecast";
  bmrKcal: number;
  unknownSessions: number;
  target: Macros;
  intake: { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null } | null;
  intakeIncomplete: boolean;
  deltaKcal: number | null;
}

export type NutritionPlan =
  | { available: false; reason: string }
  | {
      available: true;
      weekStart: string;
      baseline: Baseline & { bmrDays: number; neatDays: number; weightDate: string };
      rates: Rates;
      settings: NutritionSettings;
      days: NutritionPlanDay[];
      history: {
        rangeDays: number;
        daysLogged: number;
        daysComplete: number;
        hitRatePct: number | null;
        avgDeltaKcal: number | null;
        avgProteinG: number | null;
        avgProteinPerKg: number | null;
        lastLoggedDate: string | null;
        /** Energiebilanz-Prognose: Ø-Abweichung vom Ziel inkl. Ueberschuss -> kg/Woche */
        projectedKgPerWeek: number | null;
      };
    };

const key = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (k: string, n: number) => {
  const d = new Date(`${k}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return key(d);
};
function sportOfWorkout(type: string): Sport {
  const t = type.toLowerCase();
  if (/run/.test(t)) return "run";
  if (/cycl|bik|ride|spinning/.test(t)) return "ride";
  if (/strength|weight|gym/.test(t)) return "strength";
  return "other";
}

export async function loadNutritionPlan(userId: string, weekStart: string, today: string): Promise<NutritionPlan> {
  const since90 = new Date(`${addDays(today, -90)}T00:00:00Z`);
  const weekEnd = addDays(weekStart, 7);
  const histFrom = addDays(today, -14);
  const [workouts, metrics, weight, profile, plan, intakeRows] = await Promise.all([
    prisma.workoutSession.findMany({
      where: { date: { gte: since90 } },
      select: { date: true, type: true, durationSec: true, distanceM: true, calories: true },
    }),
    prisma.healthMetric.findMany({
      where: { kind: { in: ["calories_bmr", "calories_active"] }, date: { gte: new Date(`${[addDays(today, -35), weekStart].sort()[0]}T00:00:00Z`) } },
      select: { date: true, kind: true, value: true },
    }),
    prisma.bodyWeightEntry.findFirst({ where: { userId }, orderBy: { date: "desc" }, select: { date: true, weightKg: true } }),
    prisma.trainingProfile.findUnique({ where: { userId }, select: { weeklyPlan: true } }),
    prisma.weeklyPlan.findFirst({
      where: { userId, weekStart: { gte: new Date(`${weekStart}T00:00:00Z`), lte: new Date(`${weekStart}T23:59:59Z`) } },
      select: { proposedSlots: true },
    }),
    prisma.nutritionLog.findMany({
      where: { date: { gte: new Date(`${[histFrom, weekStart].sort()[0]}T00:00:00Z`) } },
      select: { date: true, calories: true, protein: true, carbs: true, fat: true },
    }),
  ]);
  const lastLog = await prisma.nutritionLog.findFirst({ orderBy: { date: "desc" }, select: { date: true } });

  if (!weight) return { available: false, reason: "Kein Koerpergewicht eingetragen (Morgen-Check oder Waage)." };

  // Persoenliche Raten aus 90 Tagen
  const agg: Record<string, { kcal: number; min: number; km: number; minWithKm: number; n: number; mins: number[] }> = {};
  const workoutKcalByDay = new Map<string, number>();
  for (const w of workouts) {
    const s = sportOfWorkout(w.type);
    const a = (agg[s] ??= { kcal: 0, min: 0, km: 0, minWithKm: 0, n: 0, mins: [] });
    const min = w.durationSec / 60;
    a.mins.push(min);
    if (w.calories) { a.kcal += w.calories; a.min += min; a.n++; }
    if (w.distanceM && w.distanceM > 500) { a.km += w.distanceM / 1000; a.minWithKm += min; }
    if (w.calories) workoutKcalByDay.set(key(w.date), (workoutKcalByDay.get(key(w.date)) ?? 0) + w.calories);
  }
  const rate = (s: Sport) => (agg[s]?.min ? Math.round((agg[s].kcal / agg[s].min) * 10) / 10 : undefined);
  const pace = (s: Sport) => (agg[s]?.km ? Math.round((agg[s].minWithKm / agg[s].km) * 10) / 10 : undefined);
  const rates: Rates = {
    kcalPerMin: { run: rate("run"), ride: rate("ride"), strength: rate("strength"), other: rate("other") },
    minPerKm: { run: pace("run"), ride: pace("ride") },
    strengthMin: agg.strength ? Math.round(median(agg.strength.mins) ?? 0) || null : null,
  };

  // Grundumsatz + Alltagsbewegung aus vollen Garmin-Tagen (heute ist unvollstaendig)
  const bmrVals: number[] = [];
  const neatVals: number[] = [];
  const activeByDay = new Map<string, number>();
  const bmrByDay = new Map<string, number>();
  for (const m of metrics) {
    const k = key(m.date);
    if (m.kind === "calories_active") activeByDay.set(k, m.value);
    if (m.kind === "calories_bmr") bmrByDay.set(k, m.value);
    if (k >= today) continue;
    if (m.kind === "calories_bmr" && k >= addDays(today, -14)) bmrVals.push(m.value);
    if (m.kind === "calories_active" && k >= addDays(today, -28)) neatVals.push(Math.max(0, m.value - (workoutKcalByDay.get(k) ?? 0)));
  }
  const bmr = median(bmrVals);
  if (bmr == null) return { available: false, reason: "Keine Garmin-Grundumsatzwerte (calories_bmr) der letzten 14 Tage." };
  const neat = median(neatVals) ?? 0;

  const s = (profile?.weeklyPlan as { nutrition?: Partial<NutritionSettings> } | null)?.nutrition ?? {};
  const settings: NutritionSettings = { ...DEFAULTS, ...s };
  const baseline: Baseline = {
    bmr: Math.round(bmr), neat: Math.round(neat), weightKg: weight.weightKg,
    surplusKcal: settings.surplusKcal, proteinPerKg: settings.proteinPerKg, fatPerKg: settings.fatPerKg,
  };

  const intakeByDay = new Map(intakeRows.map((r) => [key(r.date), r]));
  const planDays = ((plan?.proposedSlots as { days?: Array<{ date: string; sessions?: PlannedSessionLike[] }> } | null)?.days) ?? [];
  const planByDay = new Map(planDays.map((d) => [d.date, d.sessions ?? []]));

  const days: NutritionPlanDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    const sess = (planByDay.get(date) ?? []).map((ps) => {
      const est = sessionKcal(ps, rates);
      return { title: ps.title ?? "", kcal: est?.kcal ?? null, minutes: est?.minutes ?? null };
    });
    const actual = workoutKcalByDay.get(date);
    let trainingKcal = 0;
    let trainingSource: NutritionPlanDay["trainingSource"] = "none";
    if (date < today) {
      if (actual) { trainingKcal = Math.round(actual); trainingSource = "actual"; }
    } else {
      trainingKcal = sess.reduce((a, x) => a + (x.kcal ?? 0), 0);
      if (trainingKcal > 0) trainingSource = "plan";
      if (date === today && actual && actual > trainingKcal) { trainingKcal = Math.round(actual); trainingSource = "actual"; }
    }
    // Garmin-aktive Kalorien sind die Basis. Vergangene Tage: genau Garmins Wert.
    // Heute ist Garmin noch unvollstaendig -> mindestens die Prognose. Zukunft: Prognose
    // = Alltag (Garmin) + geplantes Training (deine Garmin-kcal/min).
    const forecast = Math.round(baseline.neat + trainingKcal);
    const garminActive = activeByDay.get(date);
    let activeKcal = forecast;
    let activeSource: NutritionPlanDay["activeSource"] = "forecast";
    if (garminActive != null && date < today) { activeKcal = Math.round(garminActive); activeSource = "garmin"; }
    else if (garminActive != null && date === today && garminActive >= forecast) { activeKcal = Math.round(garminActive); activeSource = "garmin"; }
    const bmrKcal = Math.round(date < today && bmrByDay.get(date) != null ? bmrByDay.get(date)! : baseline.bmr);
    const target = macrosFor(bmrKcal + activeKcal + baseline.surplusKcal, baseline);
    const it = intakeByDay.get(date);
    const intake = it ? { kcal: it.calories, protein: it.protein, carbs: it.carbs, fat: it.fat } : null;
    return {
      date, dow: DOW[i], sessions: sess, trainingKcal, trainingSource, activeKcal, activeSource, bmrKcal,
      unknownSessions: sess.filter((x) => x.kcal == null).length,
      target, intake,
      intakeIncomplete: !!it && (it.calories ?? 0) < INCOMPLETE_KCAL,
      deltaKcal: it?.calories != null && date < today ? Math.round(it.calories - target.kcal) : null,
    };
  });

  // Rueckblick 14 volle Tage: Zufuhr vs. Ziel mit echten Workout-kcal
  const hist: Array<{ delta: number; protein: number | null; hit: boolean }> = [];
  let logged = 0;
  for (let i = 1; i <= 14; i++) {
    const d = addDays(today, -i);
    const it = intakeByDay.get(d);
    if (!it || it.calories == null) continue;
    logged++;
    if (it.calories < INCOMPLETE_KCAL) continue;
    // Rueckblick mit Garmins echten Tageswerten (Grundumsatz + aktive kcal)
    const act = activeByDay.get(d);
    const t = act != null
      ? macrosFor((bmrByDay.get(d) ?? baseline.bmr) + act + baseline.surplusKcal, baseline)
      : dayTarget(Math.round(workoutKcalByDay.get(d) ?? 0), baseline);
    const delta = it.calories - t.kcal;
    hist.push({ delta, protein: it.protein, hit: Math.abs(delta) <= t.kcal * HIT_TOLERANCE });
  }
  const avgDelta = hist.length ? Math.round(hist.reduce((a, h) => a + h.delta, 0) / hist.length) : null;
  const prot = hist.map((h) => h.protein).filter((p): p is number => p != null);
  const avgProtein = prot.length ? Math.round(prot.reduce((a, p) => a + p, 0) / prot.length) : null;

  return {
    available: true,
    weekStart,
    baseline: { ...baseline, bmrDays: bmrVals.length, neatDays: neatVals.length, weightDate: key(weight.date) },
    rates,
    settings,
    days,
    history: {
      rangeDays: 14,
      daysLogged: logged,
      daysComplete: hist.length,
      hitRatePct: hist.length ? Math.round((hist.filter((h) => h.hit).length / hist.length) * 100) : null,
      avgDeltaKcal: avgDelta,
      avgProteinG: avgProtein,
      avgProteinPerKg: avgProtein != null ? Math.round((avgProtein / weight.weightKg) * 10) / 10 : null,
      lastLoggedDate: lastLog ? key(lastLog.date) : null,
      // Ziel enthaelt den Ueberschuss; tatsaechliche Bilanz = Ueberschuss + Abweichung
      projectedKgPerWeek: avgDelta != null ? Math.round(((settings.surplusKcal + avgDelta) * 7 / 7700) * 100) / 100 : null,
    },
  };
}

const baseline_surplus = (p: Extract<NutritionPlan, { available: true }>) => `${p.baseline.surplusKcal} Ueberschuss`;

/** Kurzfassung fuer den Coach-Prompt. */
export function nutritionPlanText(p: NutritionPlan): string {
  if (!p.available) return `Ernaehrungsziele nicht berechenbar: ${p.reason}`;
  const b = p.baseline;
  const L: string[] = [];
  L.push(`Basis (eigene Daten): Grundumsatz ${b.bmr} kcal (Garmin, ${b.bmrDays} Tage), Alltag ${b.neat} kcal (${b.neatDays} Tage), Gewicht ${b.weightKg} kg (${b.weightDate}), Ziel: ${b.surplusKcal >= 0 ? "+" : ""}${b.surplusKcal} kcal ueber Erhalt (User-Wunsch: 50-100). Aktive kcal = Garmin (vergangen/heute), sonst Prognose. Protein ${b.proteinPerKg} g/kg, Fett ${b.fatPerKg} g/kg, Rest Kohlenhydrate.`);
  for (const d of p.days) {
    const sess = d.sessions.length ? d.sessions.map((x) => `${x.title}${x.kcal != null ? ` ~${x.kcal}` : " (?)"}`).join(", ") : "kein Training";
    const it = d.intake ? ` | gegessen ${d.intake.kcal ?? "—"} kcal, P ${d.intake.protein ?? "—"} g${d.intakeIncomplete ? " (wohl unvollstaendig)" : ""}` : "";
    L.push(`${d.dow} ${d.date}: Ziel ${d.target.kcal} kcal (P ${d.target.protein} / KH ${d.target.carbs} / F ${d.target.fat} g) = Grundumsatz ${d.bmrKcal} + aktiv ${d.activeKcal} ${d.activeSource === "garmin" ? "(Garmin)" : "(Prognose)"} + ${baseline_surplus(p)} — ${sess}${it}`);
  }
  const h = p.history;
  if (h.daysComplete) {
    L.push(`Rueckblick 14 Tage: ${h.daysComplete} vollstaendig getrackte Tage, Ziel getroffen (±10 %) an ${h.hitRatePct} %, Ø Abweichung ${h.avgDeltaKcal! >= 0 ? "+" : ""}${h.avgDeltaKcal} kcal/Tag, Protein Ø ${h.avgProteinG} g (${h.avgProteinPerKg} g/kg). Prognose bei diesem Muster: ${h.projectedKgPerWeek! >= 0 ? "+" : ""}${h.projectedKgPerWeek} kg/Woche (Energiebilanz-Schaetzung).`);
  } else {
    L.push(`Rueckblick: keine vollstaendig getrackten Tage in den letzten 14 Tagen${h.lastLoggedDate ? ` (letzter MFP-Eintrag ${h.lastLoggedDate})` : ""} — keine Aussage ueber die tatsaechliche Ernaehrung, nichts annehmen.`);
  }
  return L.join("\n");
}
