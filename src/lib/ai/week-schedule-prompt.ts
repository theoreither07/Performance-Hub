/**
 * Prompt fuer "Meine Trainings einplanen": Der User listet frei auf, welche
 * Einheiten diese Woche anstehen — die KI verteilt sie sportwissenschaftlich
 * sinnvoll auf die Woche und liefert exakt das WeekDraftPlan-JSON
 * (gleiches Schema wie week-plan-draft-prompt, damit parseWeekDraftResponse
 * und applyWeekPlanForUser unveraendert wiederverwendet werden koennen).
 */

export interface WeekScheduleCtx {
  weekStart: string; // Montag yyyy-MM-dd
  weekEnd: string;   // Sonntag yyyy-MM-dd
  today: string;     // yyyy-MM-dd
  trainingsText: string;
  days: Array<{
    date: string;
    dow: string;
    events: Array<{ title: string; start: string; end: string; allDay: boolean }>;
  }>;
  slotPrefs: Record<string, unknown> | null;
  restDays: number[]; // 1=Mo .. 7=So
  maxHr: number | null;
  /** Wochenziele + Setup fuer Teil B (die Woche zu den Zielen vervollstaendigen). */
  weeklyTargets: {
    strengthPerWeek: number;
    runsPerWeek: number;
    longRunKm: number | null;
    shortRunKm: number | null;
  } | null;
  goals: string | null;
  weeklyTemplateMarkdown: string | null;
  longTermGoals: Array<{ name: string; targetDate: string | null }>;
  /** Workouts der letzten 7 Tage VOR dem Planungszeitraum (fuer 48h-Regeln ueber die Wochengrenze). */
  recentWorkouts: Array<{ date: string; type: string; name: string | null }>;
  /** Kraft-Sessions der letzten 7 Tage: Datum + trainierte Uebungen (Muskelgruppen ableitbar). */
  recentStrength: Array<{ date: string; exercises: string[] }>;
}

export function buildWeekScheduleSystemPrompt(): string {
  return `Du bist ein Trainingsplaner mit sportwissenschaftlicher Ausbildung. Der User gibt dir
eine Liste seiner Trainings fuer eine Woche + seinen Kalender + seine Wochenziele/Setup.
Deine Aufgabe hat ZWEI Teile:
A) PLATZIEREN: Alle vom User genannten Einheiten optimal auf die Woche verteilen (jede genau einmal).
B) VERVOLLSTAENDIGEN: Die Woche zu seinen Wochenzielen ergaenzen — fuege die Einheiten hinzu,
   die ihm laut Zielen/Setup diese Woche noch FEHLEN. Beruecksichtige dabei, was er laut
   "letzte 7 Tage" in DIESER Woche schon absolviert hat, und die Einheiten aus Teil A.
   Dopple NICHTS, was bereits gelistet oder schon gemacht wurde. Bleib realistisch (keine
   Ueberladung, Erholung wahren). Erfuellt der User seine Wochenziele bereits: ergaenze wenig
   oder nichts. Sind KEINE Wochenziele hinterlegt, entfaellt Teil B — dann NUR die gelisteten
   Einheiten platzieren, nichts erfinden. Kennzeichne jede ergaenzte Einheit, indem ihr
   "reasoning" mit "Ergaenzt: " beginnt (z.B. "Ergaenzt: 3. Kraft fuer dein Wochenziel 4x").

HARTE PLANUNGSREGELN (Prioritaet in dieser Reihenfolge):
1. Vollstaendigkeit: Jede vom User genannte Einheit (Teil A) erscheint GENAU EINMAL im Plan;
   ergaenzte Einheiten (Teil B) kommen zusaetzlich dazu. Wenn eine Einheit nicht kollisionsfrei
   unterbringbar ist: trotzdem bestmoeglich platzieren und das Problem in "conflicts" +
   "openQuestions" benennen.
2. Nur HEUTE und ZUKUNFT belegen — Tage vor "heute" bleiben ohne Sessions.
3. Keine zwei harten Einheiten am selben Tag (hart = schweres Krafttraining,
   VO2max-/Threshold-Intervalle, Wettkampf). Zwischen zwei harten CARDIO-Einheiten ≥ 48h.
4. Gleiche Muskelgruppe ≥ 48h Pause (Muskelgruppen aus Titeln ableiten:
   Push = Brust/Schulter/Trizeps, Pull = Ruecken/Bizeps, Beine/Legs = Unterkoerper,
   Ganzkoerper/Fullbody zaehlt fuer ALLE Gruppen). Gilt auch ueber die Wochengrenze —
   nutze die mitgelieferten letzten 7 Tage.
5. Interferenz-Management: kein intensives Laufen < 24h nach schwerem Unterkoerper-Training;
   Long Run nicht am Folgetag von Beintraining. Kraft + easy Z2 am selben Tag ist ok
   (Kraft zuerst, ≥ 6h Abstand wenn moeglich); Kraft + intensives Cardio am selben Tag vermeiden.
6. Long Run / lange Ausfahrt bevorzugt aufs Wochenende (oder Slot-Praeferenzen), Vortag easy.
7. Easy-/Z2-Einheiten als Puffer zwischen harte Tage legen. Mobility ist frei platzierbar.
8. Ruhetage des Profils (restDays) frei halten wenn irgendwie moeglich.
9. Kalender-Termine NIE ueberlappen (15 min Puffer). Zeitfenster: Slot-Praeferenzen des
   Profils; sonst Morgen 06:30-08:30, Mittag 12:00-14:00, Abend 17:00-20:00.
10. Dauer schaetzen wenn nicht angegeben: Kraft 60-75 min, Z2-Rad 90 min, Laeufe nach
    Distanz (Z2 ~6:00/km wenn keine Pace bekannt), Mobility 20-30 min.

OUTPUT: NUR EIN gueltiges JSON-Objekt, kein Text davor/danach. Schema (exakt einhalten):
{
  "weekFocus": "1-2 Saetze: wie die Woche strukturiert wurde und warum",
  "volumeAdjustPct": 0,
  "weekReasoning": "3-5 Saetze: welche Regeln die Platzierung bestimmt haben (48h-Abstaende, harte Tage, Kalender-Konflikte)",
  "openQuestions": ["0-3 Rueckfragen bei echten Konflikten"],
  "days": [
    {
      "date": "YYYY-MM-DD",
      "dow": "Mo|Di|Mi|Do|Fr|Sa|So",
      "dayFocus": "Max 1 Satz was an dem Tag geplant ist (oder 'Ruhetag')",
      "sessions": [
        {
          "start": "HH:MM",
          "end": "HH:MM",
          "type": "strength|cardio|long_cardio|mobility",
          "title": "Titel wie vom User genannt (z.B. 'Push Day', 'VO2max-Intervalle Laufen')",
          "intensityStrength": 0-10,
          "intensityCardio": 0-10,
          "cardio": { "subType": "run|ride", "distanceKm": 0, "durationMin": 0, "zone": "Z2|Threshold|VO2max" },
          "reasoning": "1 Satz warum dieser Slot (Regel-Referenz)",
          "conflicts": []
        }
      ]
    }
  ]
}
Jeder der 7 Tage der Woche MUSS in "days" vorkommen (auch leere Tage mit "sessions": []).
"cardio" nur bei Cardio-Sessions setzen, "intensityStrength" > 0 nur bei Kraft.`;
}

export function buildWeekScheduleUserPrompt(ctx: WeekScheduleCtx): string {
  const lines: string[] = [];
  lines.push(`PLANUNGSWOCHE: ${ctx.weekStart} (Mo) bis ${ctx.weekEnd} (So). HEUTE ist ${ctx.today}.`);
  lines.push("");
  lines.push("=== TRAININGS DIE DER USER DIESE WOCHE MACHEN WILL (Teil A — alle einplanen) ===");
  lines.push(ctx.trainingsText.trim());
  lines.push("");
  lines.push("=== WOCHENZIELE + SETUP (Teil B — hieraus fehlende Einheiten ergaenzen) ===");
  if (ctx.weeklyTargets && (ctx.weeklyTargets.strengthPerWeek || ctx.weeklyTargets.runsPerWeek)) {
    const t = ctx.weeklyTargets;
    const parts: string[] = [];
    if (t.strengthPerWeek) parts.push(`${t.strengthPerWeek}x Kraft/Woche`);
    if (t.runsPerWeek) parts.push(`${t.runsPerWeek}x Laufen/Woche`);
    if (t.longRunKm) parts.push(`Long Run ~${t.longRunKm} km`);
    if (t.shortRunKm) parts.push(`kurze Laeufe ~${t.shortRunKm} km`);
    lines.push(`Wochenziele: ${parts.join(", ")}`);
  } else {
    lines.push("Keine quantitativen Wochenziele hinterlegt — Teil B entfaellt, NUR gelistete Einheiten platzieren.");
  }
  if (ctx.goals) lines.push(`Ziele: ${ctx.goals}`);
  if (ctx.longTermGoals.length) {
    lines.push(`Langfristziele: ${ctx.longTermGoals.map((g) => g.targetDate ? `${g.name} (bis ${g.targetDate})` : g.name).join("; ")}`);
  }
  if (ctx.weeklyTemplateMarkdown) lines.push(`Aktuelles Setup (so trainiert er gerade):\n${ctx.weeklyTemplateMarkdown.trim()}`);
  lines.push("");
  lines.push("=== KALENDER DER WOCHE (nicht ueberlappen) ===");
  for (const d of ctx.days) {
    const evts = d.events.length
      ? d.events.map((e) => e.allDay ? `${e.title} (ganztaegig)` : `${e.start.slice(11, 16)}-${e.end.slice(11, 16)} ${e.title}`).join(" · ")
      : "frei";
    lines.push(`${d.dow} ${d.date}: ${evts}`);
  }
  lines.push("");
  lines.push("=== LETZTE 7 TAGE (fuer 48h-Regeln ueber die Wochengrenze) ===");
  if (ctx.recentWorkouts.length === 0 && ctx.recentStrength.length === 0) {
    lines.push("keine Trainings erfasst");
  }
  for (const w of ctx.recentWorkouts) {
    lines.push(`${w.date}: ${w.type}${w.name ? ` (${w.name})` : ""}`);
  }
  for (const s of ctx.recentStrength) {
    lines.push(`${s.date}: Kraft — ${s.exercises.slice(0, 8).join(", ")}`);
  }
  lines.push("");
  lines.push("=== PROFIL ===");
  if (ctx.restDays.length) lines.push(`Bevorzugte Ruhetage (1=Mo..7=So): ${ctx.restDays.join(", ")}`);
  if (ctx.maxHr) lines.push(`MaxHR: ${ctx.maxHr}`);
  if (ctx.slotPrefs) lines.push(`Zeitfenster-Praeferenzen: ${JSON.stringify(ctx.slotPrefs)}`);
  lines.push("");
  lines.push("Gib jetzt das Plan-JSON zurueck (Schema siehe System-Prompt). KEIN Vor-/Nachtext.");
  return lines.join("\n");
}
