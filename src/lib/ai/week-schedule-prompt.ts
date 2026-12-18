/**
 * Prompt fuer den Wochenplaner ("Woche planen"): Die KI legt fest, AN WELCHEM TAG
 * welche Einheit ansteht — bewusst OHNE Uhrzeit (der User waehlt die Zeit selbst).
 * Sie verteilt die vom User gelisteten Einheiten (optional) und ergaenzt die Woche
 * zu seinen Zielen. Beruecksichtigt FH-Tage inkl. Heimweg, Pruefungen, die
 * Trainingsphase bis zum Hauptwettkampf, Erholung (Garmin) und die letzten 14 Tage.
 *
 * Alle Fakten werden vorab berechnet uebergeben (Phase, Wochen bis zum Rennen,
 * FH-Zeiten) — die KI soll nichts davon schaetzen. Output-Schema = WeekDraftPlan
 * (parseWeekDraftResponse), Sessions ohne start/end.
 */

export interface WeekScheduleCtx {
  weekStart: string; // Montag yyyy-MM-dd
  weekEnd: string;   // Sonntag yyyy-MM-dd
  today: string;     // yyyy-MM-dd
  /** Vom User gelistete Einheiten; leer = Coach stellt die Woche selbst zusammen */
  trainingsText: string;
  days: Array<{
    date: string;
    dow: string;
    /** FH-Lehrveranstaltungen des Tages (aus dem CIS-Abgleich) */
    fh: { from: string; to: string; titles: string[] } | null;
    /** Sonstige Termine (ganztaegig oder mit Zeit) */
    other: string[];
  }>;
  /** Heimweg FH -> zuhause in Minuten (vom User), null = unbekannt */
  commuteMinutes: number | null;
  /** Pruefungen/Tests in der Woche und am Montag danach */
  exams: Array<{ date: string; title: string }>;
  restDays: number[]; // 1=Mo .. 7=So
  maxHr: number | null;
  weeklyTargets: {
    strengthPerWeek: number;
    runsPerWeek: number;
    longRunKm: number | null;
    shortRunKm: number | null;
  } | null;
  goals: string | null;
  weeklyTemplateMarkdown: string | null;
  /** Vorab berechnete Intensitaets-Variante dieser Woche (A/B-Wechsel), null = keiner hinterlegt */
  intensityVariant: string | null;
  /** Hauptwettkampf (naechstes aktives Rennen) mit vorab berechneter Phase */
  mainRace: { name: string; date: string; weeksTo: number; phase: string } | null;
  otherRaces: Array<{ name: string; date: string }>;
  /** Offene private Ziele aus der Zielkarte (Titel, Datum, Beschreibung — wortgetreu) */
  privateGoals: Array<{ title: string; targetDate: string | null; description: string | null }>;
  /** Garmin-Werte der letzten Tage (nur vorhandene) */
  recovery: Array<{ date: string; readiness: number | null; hrv: number | null; sleepScore: number | null; rhr: number | null }>;
  /** Trainings der letzten 14 Tage */
  recentWorkouts: Array<{ date: string; type: string; name: string | null; durationMin: number; distanceKm: number | null; load: number | null }>;
  /** Kraft-Sessions der letzten 7 Tage: Datum + Uebungen */
  recentStrength: Array<{ date: string; exercises: string[] }>;
  /** Anpassen eines bestehenden Tagesplans per User-Feedback */
  refine?: { previousPlan: unknown; feedback: string };
  /** Ernaehrungsziele je Tag + Rueckblick (Text, vorab berechnet) */
  nutrition?: string | null;
  /** Plan gegen Ist der Woche bisher (Text, vorab berechnet); null = kein Plan */
  planVsActual?: string | null;
  /** Krankheit in den 7 Tagen vor dem ersten planbaren Tag (vorab berechnet); null = keine */
  sickness?: {
    firstPlanDay: string;
    daysSinceSickness: number | null;
    rampUpStage: string;
    rationale: string;
    days: Array<{ date: string; markers: string[] }>;
  } | null;
}

/** Trainingsphase aus Wochen bis zum Rennen (klassische Periodisierung). */
export function phaseFor(weeksTo: number): string {
  if (weeksTo > 16) return "Grundlage (Base): aerobe Basis, Volumen langsam steigern, wenig hohe Intensitaet, Kraft aufbauen";
  if (weeksTo > 6) return "Aufbau (Build): wettkampfspezifische Intensitaet (Schwelle/VO2max), Koppeltrainings, Kraft erhalten";
  if (weeksTo > 2) return "Spezifisch/Peak: Rennpace, Koppeltrainings, hoechste Qualitaet, Volumen stabil";
  if (weeksTo >= 0) return "Tapering: Volumen deutlich runter (−40–60 %), Intensitaet kurz halten, frisch werden";
  return "nach dem Rennen: Regeneration";
}

export function buildWeekScheduleSystemPrompt(): string {
  return `Du bist ein erfahrener Ausdauer- und Krafttrainer (Duathlon/Triathlon, Laufen, Kraft).
Du planst die Trainingswoche eines Studenten. WICHTIG: Du planst NUR, AN WELCHEM TAG welche
Einheit ansteht — KEINE Uhrzeiten. Der User entscheidet selbst, wann am Tag er trainiert.

AUFGABE
0) FESTE WOCHENSTRUKTUR: Steht im Setup eine verbindliche Wochenstruktur, ist sie GESETZ:
   genau diese Anzahl und Art an Einheiten, jede Woche — nicht mehr, nicht weniger, keine
   anderen Sportarten. Die vorab berechnete Intensitaets-Variante (A/B) dieser Woche
   bestimmt, welche intensive Einheit Schwelle und welche Intervalle ist. Steigerung nur
   ueber Dauer/Distanz/Last (hoechstens ca. +10 % ggue. den letzten 14 Tagen), nie ueber
   zusaetzliche Einheiten. Die intensiven Einheiten (z. B. 1x Rad intensiv + 1x Laufen
   intensiv) sind PFLICHT und duerfen nie fehlen oder durch lockere ersetzt werden.
   KRAFT-ARTEN: Oberkoerper-Einheiten sind IMMER Hypertrophie (Titel "Oberkoerper
   Hypertrophie", keine Athletik-/Leicht-Variante). Nur beim Unterkoerper gibt es zwei
   Arten: 1x "Unterkoerper Hypertrophie" (schwer, Muskelaufbau) und 1x "Unterkoerper
   Athletik" (kurz & funktional: Plyo, Sprungkraft, Single-Leg-Stabilitaet).
A) Falls der User Einheiten auflistet: jede genau einmal auf einen passenden Tag legen
   (Wuensche wie "Sa keine Zeit" beachten).
B) Ohne feste Struktur: die Woche zu seinen Zielen vervollstaendigen; ergaenzte Einheiten:
   "reasoning" beginnt mit "Ergaenzt: ". Erfinde keine Sportarten, die weder in Setup,
   Zielen noch in den letzten 14 Tagen vorkommen (z. B. kein Schwimmen, wenn er nie schwimmt).

TAGES-REGELN (in dieser Prioritaet)
1. Nur heute und Zukunft belegen. Tage vor "heute" bleiben leer.
2. FH-TAGE: Die Liste zeigt je Tag die FH-Zeiten in Wien. Trainieren kann er erst NACH
   FH-Ende + Heimweg. Ist der Heimweg angegeben, rechne damit; ist er unbekannt, nimm
   KEINEN Wert an, sondern behandle lange FH-Tage (Ende nach ca. 15 Uhr) vorsichtig.
   Lange FH-Tage: hoechstens eine kurze/lockere Einheit (Z1/Z2, Mobility) oder frei.
   Schluessel-Einheiten (Long Run, lange Ausfahrt, Intervalle, Koppeltraining, schwere
   Kraft) auf freie oder kurze FH-Tage und das Wochenende.
3. PRUEFUNGEN: am Pruefungstag und am Tag davor keine harte Einheit (nur locker/Mobility
   oder frei). Lernstress ist Belastung — in Pruefungswochen Gesamtvolumen eher senken.
4. ERHOLUNG: Sinken Training Readiness/HRV deutlich oder ist der Schlaf schlecht, in den
   ersten Tagen der Woche Intensitaet reduzieren. Nenne das im "weekReasoning".
   KRANKHEIT geht VOR der festen Wochenstruktur: Ist ein Krankheitsverlauf angegeben,
   gilt die vorab berechnete Einstiegsstufe fuer den ersten planbaren Tag:
   - test-day: nur eine lockere Einheit (Z1/Z2 kurz oder leichter Oberkoerper) oder frei.
   - easy-only: nur Z1/Z2 und moderate Kraft, KEINE intensiven Einheiten, kein Long Run.
   - moderate-cap: fast normal, max. RPE 7, Long Run/lange Ausfahrt 20-30 % kuerzer.
   Danach stufenweise steigern (ca. eine Stufe alle 2 Tage). Was deswegen aus der
   Struktur entfaellt, nennst du im weekReasoning ("wegen Krankheit ausgelassen").
   Lieber eine Woche sanft einsteigen als sofort wieder ueberlasten.
5. Keine zwei harten Einheiten am selben Tag; zwischen harten Cardio-Einheiten ≥ 48 h.
   Hart = schwere Kraft, Schwelle/VO2max-Intervalle, Koppeltraining, Wettkampf.
6. Gleiche Muskelgruppe ≥ 48 h Pause (auch ueber die Wochengrenze, siehe letzte 7 Tage).
   Push = Brust/Schulter/Trizeps (Dips!), Pull = Ruecken/Bizeps (Klimmzuege!), Beine.
7. Interferenz: Der Hypertrophie-Beintag liegt NIE am selben Tag wie eine intensive
   Einheit und NIE am Tag direkt davor (gilt fuer intensives Laufen UND intensives Rad).
   Long Run nicht am Tag nach dem Hypertrophie-Beintag. Kraft + lockeres Z2 am selben
   Tag ist ok.
8. Long Run / lange Rad-Einheit / Koppeltraining bevorzugt aufs Wochenende.
9. Viele Einheiten auf 7 Tage heisst Doppeltage: kombiniere Kraft mit einer LOCKEREN
   Ausdauer-Einheit am selben Tag, nie zwei harte. Bevorzugte Ruhetage frei halten,
   wenn moeglich; ein kompletter Ruhetag nur, wenn die feste Struktur das ohne
   Regelverstoss zulaesst.
10. Ziele konkret bedienen, aber phasengerecht:
    - Duathlon (Laufen–Rad–Laufen): Laufen + Rad; Koppeltrainings (Rad→Lauf) ab Aufbau.
    - Halbmarathon-Zielpace: Schwellen-/Tempo-Laeufe nahe Zielpace ab Aufbau.
    - Klimmzug-/Dips-Ziele: 2x/Woche Oberkoerper-Kraft mit Klimmzug-/Dip-Saetzen
      (z. B. mehrere Saetze knapp vor Muskelversagen, Progression), 48 h Abstand.
    - Langfristziele (z. B. Ironman 2028) nur als Richtung (aerobe Basis), nicht diese Woche erzwingen.
11. Konkret werden: Distanz oder Dauer und Zone bei Cardio; bei Kraft die Schluessel-
    Uebungen mit Saetzen/Wiederholungen. Bekannte Werte (Paces, Zonen) aus den Daten nehmen;
    fehlt etwas, Zone (Z2/Schwelle/VO2max) statt erfundener Pace angeben.

OUTPUT: NUR EIN gueltiges JSON-Objekt, kein Text davor/danach. Schema (exakt einhalten):
{
  "weekFocus": "1-2 Saetze: Schwerpunkt der Woche in der aktuellen Phase",
  "volumeAdjustPct": 0,
  "weekReasoning": "3-5 Saetze: warum diese Tagesverteilung (FH-Tage, Pruefungen, Erholung, Phase)",
  "openQuestions": ["0-3 Rueckfragen, nur bei echten Unklarheiten"],
  "days": [
    {
      "date": "YYYY-MM-DD",
      "dow": "Mo|Di|Mi|Do|Fr|Sa|So",
      "dayFocus": "Max 1 Satz (oder 'Ruhetag')",
      "sessions": [
        {
          "type": "strength|cardio|long_cardio|mobility",
          "title": "z. B. 'Long Run Z2', 'Pull + Klimmzug-Saetze', 'Koppeltraining Rad→Lauf'",
          "intensityStrength": 0-10,
          "intensityCardio": 0-10,
          "exercises": [{ "name": "Klimmzuege", "sets": 4, "reps": "max-1", "intensity": "RPE 8" }],
          "cardio": { "subType": "run|ride|brick", "distanceKm": 0, "durationMin": 0, "zone": "Z2|Threshold|VO2max" },
          "hard": false,
          "heavyLegs": false,
          "reasoning": "1 Satz warum an diesem Tag (Regel-Referenz)",
          "conflicts": []
        }
      ]
    }
  ]
}
KEINE Felder "start"/"end". Jeder der 7 Tage MUSS in "days" vorkommen (leere Tage: "sessions": []).
"hard": true NUR bei intensiven Einheiten (Schwelle, Intervalle/VO2max, Koppeltraining,
Wettkampf), sonst false. "heavyLegs": true NUR beim Hypertrophie-Beintag, sonst false.
Diese Markierungen werden im Code geprueft — markiere ehrlich.
FINAL-CHECK vor der Ausgabe: (1) Anzahl und Art jeder Einheit laut Wochenstruktur
vollstaendig, inkl. beider intensiver Einheiten? (2) Oberkoerper = Hypertrophie,
Unterkoerper = 1x Hypertrophie + 1x Athletik? (3) Hypertrophie-Beintag weder am Tag einer
intensiven Einheit noch am Tag davor? (4) nie zwei intensive Einheiten an einem Tag?
"cardio" nur bei Cardio, "exercises" nur bei Kraft, "intensityStrength" > 0 nur bei Kraft.`;
}

export function buildWeekScheduleUserPrompt(ctx: WeekScheduleCtx): string {
  const L: string[] = [];
  L.push(`PLANUNGSWOCHE: ${ctx.weekStart} (Mo) bis ${ctx.weekEnd} (So). HEUTE ist ${ctx.today}.`);
  L.push("");
  L.push("=== VOM USER GELISTETE EINHEITEN (Teil A) ===");
  L.push(ctx.trainingsText.trim() || "Keine gelistet — stell die Woche selbst passend zu Zielen und Phase zusammen.");
  L.push("");

  L.push("=== HAUPTWETTKAMPF + PHASE (vorab berechnet, nicht neu schaetzen) ===");
  if (ctx.mainRace) {
    L.push(`${ctx.mainRace.name} am ${ctx.mainRace.date} — noch ${ctx.mainRace.weeksTo} Wochen. Phase: ${ctx.mainRace.phase}`);
  } else {
    L.push("Kein Rennen hinterlegt.");
  }
  if (ctx.otherRaces.length) L.push(`Weitere Rennen: ${ctx.otherRaces.map((r) => `${r.name} (${r.date})`).join("; ")}`);
  L.push("");

  L.push("=== ZIELE ===");
  if (ctx.privateGoals.length) {
    for (const g of ctx.privateGoals) {
      L.push(`- ${g.title}${g.targetDate ? ` (bis ${g.targetDate})` : ""}${g.description ? ` — ${g.description}` : ""}`);
    }
  }
  if (ctx.goals) L.push(`Profil-Ziele: ${ctx.goals}`);
  if (ctx.weeklyTargets && (ctx.weeklyTargets.strengthPerWeek || ctx.weeklyTargets.runsPerWeek)) {
    const t = ctx.weeklyTargets;
    const parts: string[] = [];
    if (t.strengthPerWeek) parts.push(`${t.strengthPerWeek}x Kraft`);
    if (t.runsPerWeek) parts.push(`${t.runsPerWeek}x Laufen`);
    if (t.longRunKm) parts.push(`Long Run ~${t.longRunKm} km`);
    if (t.shortRunKm) parts.push(`kurze Laeufe ~${t.shortRunKm} km`);
    L.push(`Wochenziele: ${parts.join(", ")}`);
  }
  if (ctx.weeklyTemplateMarkdown) L.push(`Setup / Wochenstruktur:\n${ctx.weeklyTemplateMarkdown.trim()}`);
  if (ctx.intensityVariant) L.push(`DIESE WOCHE (vorab berechnet, verbindlich): ${ctx.intensityVariant}`);
  L.push("");

  L.push("=== TAGE: FH + TERMINE ===");
  L.push(ctx.commuteMinutes != null
    ? `Heimweg FH (Wien) -> zuhause: ${ctx.commuteMinutes} min (vom User angegeben).`
    : "Heimweg FH -> zuhause: unbekannt (keinen Wert annehmen).");
  for (const d of ctx.days) {
    const parts: string[] = [];
    if (d.fh) {
      const home = ctx.commuteMinutes != null ? addMin(d.fh.to, ctx.commuteMinutes) : null;
      parts.push(`FH in Wien ${d.fh.from}–${d.fh.to}${home ? ` (zuhause fruehestens ~${home})` : ""}: ${d.fh.titles.join(", ")}`);
    } else {
      parts.push("keine FH");
    }
    if (d.other.length) parts.push(`sonst: ${d.other.join(" · ")}`);
    L.push(`${d.dow} ${d.date}: ${parts.join(" | ")}`);
  }
  L.push("");

  L.push("=== PRUEFUNGEN ===");
  L.push(ctx.exams.length ? ctx.exams.map((e) => `${e.date}: ${e.title}`).join("\n") : "keine in diesem Zeitraum");
  L.push("");

  if (ctx.sickness) {
    const s = ctx.sickness;
    L.push("=== KRANKHEIT (vorab berechnet, verbindlich) ===");
    L.push(`Krank-Tage: ${s.days.length ? s.days.map((d) => `${d.date}${d.markers.length ? ` (${d.markers.join(", ")})` : ""}`).join("; ") : "keine erkannt"}`);
    if (s.daysSinceSickness != null) L.push(`Tage seit letztem Krank-Tag: ${s.daysSinceSickness}`);
    L.push(`Einstiegsstufe ab ${s.firstPlanDay}: ${s.rampUpStage} — ${s.rationale}`);
    L.push("");
  }
  if (ctx.planVsActual) {
    L.push("=== PLAN GEGEN IST (diese Woche bisher, vorab abgeglichen) ===");
    L.push(ctx.planVsActual);
    L.push("Verpasstes nicht stur nachholen; nur umlegen, wenn die Regeln es erlauben. Zusaetzliche Workouts als Belastung mitrechnen.");
    L.push("");
  }
  if (ctx.nutrition) {
    L.push("=== ERNAEHRUNG (Ziel je Tag nach Trainingsplan + Rueckblick, vorab berechnet) ===");
    L.push(ctx.nutrition);
    L.push("Diese Zahlen nicht neu schaetzen. Ein Plan-Update aendert die Tagesziele automatisch.");
    L.push("");
  }
  L.push("=== ERHOLUNG (Garmin, letzte Tage) ===");
  if (ctx.recovery.length) {
    for (const r of ctx.recovery) {
      const p: string[] = [];
      if (r.readiness != null) p.push(`Readiness ${Math.round(r.readiness)}`);
      if (r.hrv != null) p.push(`HRV ${Math.round(r.hrv)} ms`);
      if (r.sleepScore != null) p.push(`Schlaf ${Math.round(r.sleepScore)}`);
      if (r.rhr != null) p.push(`Ruhepuls ${Math.round(r.rhr)}`);
      if (p.length) L.push(`${r.date}: ${p.join(", ")}`);
    }
  } else {
    L.push("keine Daten");
  }
  L.push("");

  L.push("=== TRAINING LETZTE 14 TAGE ===");
  if (ctx.recentWorkouts.length === 0 && ctx.recentStrength.length === 0) L.push("keine Trainings erfasst");
  for (const w of ctx.recentWorkouts) {
    const p = [`${w.durationMin} min`];
    if (w.distanceKm) p.push(`${w.distanceKm} km`);
    if (w.load) p.push(`Load ${Math.round(w.load)}`);
    L.push(`${w.date}: ${w.type}${w.name ? ` (${w.name})` : ""} — ${p.join(", ")}`);
  }
  for (const s of ctx.recentStrength) L.push(`${s.date}: Kraft — ${s.exercises.slice(0, 8).join(", ")}`);
  L.push("");

  L.push("=== PROFIL ===");
  if (ctx.restDays.length) L.push(`Bevorzugte Ruhetage (1=Mo..7=So): ${ctx.restDays.join(", ")}`);
  if (ctx.maxHr) L.push(`MaxHR: ${ctx.maxHr}`);
  L.push("");
  if (ctx.refine) {
    L.push("=== BISHERIGER PLAN (den du ueberarbeitest) ===");
    L.push(JSON.stringify(ctx.refine.previousPlan));
    L.push("");
    L.push("=== FEEDBACK DES USERS ===");
    L.push(ctx.refine.feedback.trim());
    L.push("");
    L.push("Setze das Feedback um, behalte was passt, und halte alle Regeln weiter ein. Nenne die Aenderung im weekReasoning.");
    L.push("");
  }
  L.push("Gib jetzt das Plan-JSON zurueck (Schema siehe System-Prompt, OHNE Uhrzeiten). KEIN Vor-/Nachtext.");
  return L.join("\n");
}

function addMin(hm: string, min: number): string {
  const [h, m] = hm.split(":").map(Number);
  const t = h * 60 + m + min;
  return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}
