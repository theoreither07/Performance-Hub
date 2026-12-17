import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getCurrentUser } from "@/lib/api/get-user";
import { subDays, startOfDay, format } from "date-fns";

export const dynamic = "force-dynamic";

const KCAL_PER_KG = 7700; // Energiegehalt 1 kg Körpermasse (Faustwert)

function mondayOf(dateKey: string): string {
  const d = new Date(dateKey + "T12:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

/**
 * GET /api/health/nutrition?days=30
 * Ernaehrung (MyFitnessPal) + Verbrauch (Garmin "calories") + Gewicht (BodyWeightEntry).
 * Liefert Tagesreihe, Wochen-Rueckblick (Defizit/Ueberschuss), Verbrauchsprognose und
 * eine daten-basierte kcal-Empfehlung (Gewichtstrend vs. bilanziertes Defizit).
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  const { searchParams } = new URL(req.url);
  const days = Math.min(365, Math.max(7, Number(searchParams.get("days") ?? "60")));
  const since = startOfDay(subDays(new Date(), days - 1));

  const [nutrition, burned, weights] = await Promise.all([
    prisma.nutritionLog.findMany({ where: { date: { gte: since } }, orderBy: { date: "asc" } }),
    prisma.healthMetric.findMany({ where: { kind: "calories", date: { gte: since } }, orderBy: { date: "asc" } }),
    prisma.bodyWeightEntry.findMany({ where: { userId: user.id, date: { gte: since } }, orderBy: { date: "asc" } }),
  ]);

  const burnedByDate = new Map(burned.map((m) => [format(m.date, "yyyy-MM-dd"), m.value]));
  const weightByDate = new Map(weights.map((w) => [format(w.date, "yyyy-MM-dd"), w.weightKg]));

  const daysOut = nutrition.map((n) => {
    const dateKey = format(n.date, "yyyy-MM-dd");
    const caloriesOut = burnedByDate.get(dateKey) ?? null;
    const caloriesIn = n.calories;
    return {
      date: dateKey,
      caloriesIn,
      caloriesOut,
      balance: caloriesIn !== null && caloriesOut !== null ? Math.round(caloriesIn - caloriesOut) : null,
      protein: n.protein,
      carbs: n.carbs,
      fat: n.fat,
      sugar: n.sugar,
      fiber: n.fiber,
      water: n.water,
      weightKg: weightByDate.get(dateKey) ?? null,
    };
  });

  // ---- Verbrauchsprognose: stabiler TDEE = Ø der letzten 7 Tage mit Verbrauch ----
  const recentOut = [...burnedByDate.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 7).map(([, v]) => v);
  const avgTdee = recentOut.length ? Math.round(recentOut.reduce((s, v) => s + v, 0) / recentOut.length) : null;
  const recentIn = daysOut.filter((d) => d.caloriesIn !== null).slice(-7).map((d) => d.caloriesIn as number);
  const avgIntake = recentIn.length ? Math.round(recentIn.reduce((s, v) => s + v, 0) / recentIn.length) : null;

  // ---- Wochen-Rueckblick (Mo-So, neueste zuerst) ----
  const weekMap = new Map<string, { inSum: number; outSum: number; balSum: number; daysLogged: number; balDays: number }>();
  for (const d of daysOut) {
    const wk = mondayOf(d.date);
    let w = weekMap.get(wk);
    if (!w) { w = { inSum: 0, outSum: 0, balSum: 0, daysLogged: 0, balDays: 0 }; weekMap.set(wk, w); }
    if (d.caloriesIn !== null) { w.inSum += d.caloriesIn; w.daysLogged += 1; }
    if (d.caloriesOut !== null) w.outSum += d.caloriesOut;
    if (d.balance !== null) { w.balSum += d.balance; w.balDays += 1; }
  }
  const nearestWeight = (dateKey: string): number | null => {
    // naechster Gewichtswert innerhalb ±4 Tagen
    for (let off = 0; off <= 4; off++) {
      for (const s of [off, -off]) {
        const d = new Date(dateKey + "T12:00:00Z");
        d.setUTCDate(d.getUTCDate() + s);
        const v = weightByDate.get(d.toISOString().slice(0, 10));
        if (v != null) return v;
      }
    }
    return null;
  };
  const weeks = [...weekMap.entries()]
    .sort((a, b) => (a[0] > b[0] ? -1 : 1))
    .slice(0, 6)
    .map(([weekStart, w]) => {
      const wsDate = new Date(weekStart + "T12:00:00Z");
      const weekEnd = new Date(wsDate); weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
      const weekEndKey = weekEnd.toISOString().slice(0, 10);
      const wStart = nearestWeight(weekStart);
      const wEnd = nearestWeight(weekEndKey);
      return {
        weekStart,
        weekEnd: weekEndKey,
        daysLogged: w.daysLogged,
        intakeAvg: w.daysLogged ? Math.round(w.inSum / w.daysLogged) : null,
        outAvg: w.balDays ? Math.round(w.outSum / w.balDays) : null,
        netBalance: w.balDays ? Math.round(w.balSum) : null,
        balanceAvgPerDay: w.balDays ? Math.round(w.balSum / w.balDays) : null,
        inDeficit: w.balDays ? w.balSum < 0 : null,
        weightStart: wStart,
        weightEnd: wEnd,
        weightChange: wStart != null && wEnd != null ? Math.round((wEnd - wStart) * 10) / 10 : null,
      };
    });

  // ---- Daten-basierte kcal-Empfehlung (Gewichtstrend als Ground Truth, 14 Tage) ----
  let recommendation: { headline: string; detail: string; direction: "more" | "less" | "hold"; suggestedDeltaKcal: number } | null = null;
  const last14 = daysOut.slice(-14);
  const balDays14 = last14.filter((d) => d.balance !== null);
  const avgBal14 = balDays14.length ? balDays14.reduce((s, d) => s + (d.balance as number), 0) / balDays14.length : null;
  // Gewichtstrend: erster vs letzter Gewichtswert der letzten ~14 Tage
  const wPoints = daysOut.filter((d) => d.weightKg !== null).slice(-8);
  let kgPerWeek: number | null = null;
  if (wPoints.length >= 2) {
    const first = wPoints[0], last = wPoints[wPoints.length - 1];
    const spanDays = Math.max(1, (new Date(last.date).getTime() - new Date(first.date).getTime()) / 86400000);
    kgPerWeek = Math.round(((last.weightKg as number) - (first.weightKg as number)) / spanDays * 7 * 100) / 100;
  }
  if (kgPerWeek !== null) {
    const trend = kgPerWeek > 0.15 ? "zunehmend" : kgPerWeek < -0.15 ? "abnehmend" : "stabil";
    const balTxt = avgBal14 !== null ? `bilanziert ${avgBal14 >= 0 ? "+" : ""}${Math.round(avgBal14)} kcal/Tag` : "keine vollständige Bilanz";
    // Muskelaufbau-Kontext: schneller Gewichtsverlust ist kontraproduktiv.
    if (kgPerWeek < -0.6) {
      recommendation = { direction: "more", suggestedDeltaKcal: 350,
        headline: `Du nimmst schnell ab (${kgPerWeek} kg/Woche) — zu viel fürs Muskelziel`,
        detail: `${balTxt}. Für Muskelerhalt/-aufbau bei paralleler Ausdauer: iss ~+300–400 kcal/Tag (v.a. Kohlenhydrate ums Training) und halte Protein hoch.` };
    } else if (kgPerWeek < -0.2) {
      recommendation = { direction: "more", suggestedDeltaKcal: 200,
        headline: `Moderates Defizit (${kgPerWeek} kg/Woche abnehmend)`,
        detail: `${balTxt}. Okay für Recomp, aber im Winter-Aufbau eher +150–250 kcal, sonst leidet der Muskelaufbau. Protein ≥ Ziel halten.` };
    } else if (kgPerWeek > 0.4) {
      recommendation = { direction: "less", suggestedDeltaKcal: -200,
        headline: `Du nimmst zügig zu (${kgPerWeek} kg/Woche)`,
        detail: `${balTxt}. Für sauberen Aufbau reicht ein kleiner Überschuss — ~-200 kcal bremst Fettzunahme, ohne den Muskelaufbau zu stoppen.` };
    } else {
      recommendation = { direction: "hold", suggestedDeltaKcal: 0,
        headline: `Gewicht ${trend} (${kgPerWeek >= 0 ? "+" : ""}${kgPerWeek} kg/Woche) — gute Basis`,
        detail: `${balTxt}. Passt für Recomp (Muskeln halten/aufbauen bei Ausdauer-Fokus). Feinjustieren je nach Ziel: leichter Überschuss für Winter-Aufbau, leichtes Defizit wenn's Richtung Wettkampf schlanker werden soll.` };
    }
  } else {
    recommendation = { direction: "hold", suggestedDeltaKcal: 0,
      headline: "Für eine kcal-Empfehlung fehlt der Gewichtstrend",
      detail: "Wieg dich 2–3× pro Woche (am besten morgens nüchtern). Dann vergleiche ich deinen echten Gewichtsverlauf mit dem bilanzierten Defizit und sage dir konkret, ob mehr oder weniger kcal sinnvoll sind." };
  }

  const latestWeight = wPoints.length ? wPoints[wPoints.length - 1].weightKg : (weights.length ? weights[weights.length - 1].weightKg : null);
  const proteinTargetG = latestWeight ? Math.round(latestWeight * 2) : null; // 2 g/kg fuer Aufbau

  return NextResponse.json({
    days: daysOut,
    forecast: { avgTdee, avgIntake, avgBalance: avgTdee !== null && avgIntake !== null ? avgIntake - avgTdee : null },
    weeks,
    recommendation,
    proteinTargetG,
    latestWeightKg: latestWeight,
  });
}
