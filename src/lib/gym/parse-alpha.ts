/**
 * Toleranter Parser fuer den Alpha-Progression-Datenexport (CSV).
 *
 * Die App exportiert deutschsprachige CSVs; das exakte Spaltenlayout variiert
 * zwischen Versionen. Deshalb: Delimiter-Erkennung (';' ',' Tab), Header-Zeile
 * per Spaltennamen-Regex finden, Datumsformate dd.MM.yyyy / yyyy-MM-dd,
 * Dezimalkomma bei Gewichten, RIR→RPE-Konvertierung (RPE = 10 − RIR).
 * Zeilen ohne Datum oder Uebung werden gezaehlt und uebersprungen.
 */

export interface ParsedSet {
  date: string; // yyyy-MM-dd
  exercise: string;
  setIndex: number;
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
  notes: string | null;
}

export interface ParseResult {
  sets: ParsedSet[];
  skipped: number;
  warnings: string[];
}

function detectDelimiter(line: string): string {
  const counts: [string, number][] = [
    [";", (line.match(/;/g) ?? []).length],
    ["\t", (line.match(/\t/g) ?? []).length],
    [",", (line.match(/,/g) ?? []).length],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ";";
}

/** Simple CSV-Zeile splitten, mit Support fuer "..."-quoted Felder. */
function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === delim && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/**
 * Alpha Progression haengt an den Uebungsnamen die Reihenfolge-Nummer der Einheit
 * ("2. ") und das Ziel-Wiederholungsschema (" · 10 Wdh") an. Beides variiert pro
 * Tag bzw. Plan und wuerde dieselbe Uebung in mehrere aufsplitten → hier weg,
 * damit z.B. "Latzug weit mit Obergriff · Kabelzug" ueber die Zeit zusammenbleibt.
 */
export function normalizeExerciseName(raw: string): string {
  let s = raw.trim();
  s = s.replace(/^\s*\d+\s*[.)]\s*/, "");               // fuehrende "2. " / "2) "
  s = s.replace(/\s*·\s*\d+\s*(?:Wdh\.?|Wiederholungen|reps?)\s*$/i, ""); // " · 10 Wdh"
  return s.replace(/\s+/g, " ").trim();
}

function parseDateFlexible(raw: string): string | null {
  const s = raw.trim().split(/[T ]/)[0]; // Zeitanteil abschneiden
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${year}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${year}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}

function parseNumberDe(raw: string): number | null {
  const cleaned = raw.replace(/kg|lbs?/gi, "").replace(",", ".").trim();
  if (!cleaned || /^(bw|kö?rpergewicht|body ?weight|-)$/i.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

interface ColumnMap {
  date: number;
  exercise: number;
  weight: number | null;
  reps: number | null;
  set: number | null;
  rpe: number | null;
  rir: number | null;
  notes: number | null;
}

function mapHeader(cols: string[]): ColumnMap | null {
  const find = (re: RegExp) => cols.findIndex((c) => re.test(c));
  const date = find(/^(datum|date|tag|workout.?datum)$/i);
  const exercise = find(/(übung|uebung|exercise)/i);
  if (date < 0 || exercise < 0) return null;
  return {
    date,
    exercise,
    weight: nullable(find(/(gewicht|weight|last)|\(kg\)/i)),
    // kein \b am Ende: "Wiederholungen" (Plural) muss ebenso matchen wie "Wdh."
    reps: nullable(find(/(wiederholung|wdh|reps?)/i)),
    set: nullable(find(/^(satz|set|satz.?nr|set.?nr)/i)),
    rpe: nullable(find(/^rpe/i)),
    rir: nullable(find(/^rir/i)),
    notes: nullable(find(/(notiz|note|kommentar|comment)/i)),
  };
}

const nullable = (i: number): number | null => (i >= 0 ? i : null);

export function parseAlphaExport(raw: string): ParseResult {
  const warnings: string[] = [];
  const lines = raw.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { sets: [], skipped: 0, warnings: ["Zu wenige Zeilen — ist das der komplette Export?"] };
  }

  // Header suchen (in den ersten 5 Zeilen — manche Exporte haben Titelzeilen davor)
  let headerIdx = -1;
  let delim = ";";
  let colMap: ColumnMap | null = null;
  for (let i = 0; i < Math.min(5, lines.length); i++) {
    const d = detectDelimiter(lines[i]);
    const cols = splitCsvLine(lines[i], d);
    const m = mapHeader(cols);
    if (m) {
      headerIdx = i;
      delim = d;
      colMap = m;
      break;
    }
  }
  if (headerIdx < 0 || !colMap) {
    return {
      sets: [],
      skipped: 0,
      warnings: [
        "Keine Header-Zeile mit Datum + Übung gefunden. Erwartet wird der CSV-Export aus " +
        "Alpha Progression (Profil → Daten exportieren) mit Spalten wie Datum/Übung/Gewicht/Wiederholungen.",
      ],
    };
  }

  const sets: ParsedSet[] = [];
  let skipped = 0;
  // Fallback-Satz-Zaehler pro (date, exercise) wenn keine Satz-Spalte existiert
  const counter = new Map<string, number>();

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delim);
    const dateRaw = cells[colMap.date] ?? "";
    const exercise = normalizeExerciseName(cells[colMap.exercise] ?? "");
    const date = parseDateFlexible(dateRaw);
    if (!date || !exercise) { skipped++; continue; }

    let setIndex: number;
    if (colMap.set !== null && cells[colMap.set]) {
      const n = Number(cells[colMap.set].replace(/\D/g, ""));
      setIndex = Number.isFinite(n) && n > 0 ? n : 0;
    } else {
      const key = `${date}|${exercise}`;
      setIndex = (counter.get(key) ?? 0) + 1;
      counter.set(key, setIndex);
    }

    const weightKg = colMap.weight !== null ? parseNumberDe(cells[colMap.weight] ?? "") : null;
    const repsRaw = colMap.reps !== null ? parseNumberDe(cells[colMap.reps] ?? "") : null;
    const reps = repsRaw !== null ? Math.round(repsRaw) : null;

    let rpe: number | null = null;
    if (colMap.rpe !== null) rpe = parseNumberDe(cells[colMap.rpe] ?? "");
    else if (colMap.rir !== null) {
      const rir = parseNumberDe(cells[colMap.rir] ?? "");
      if (rir !== null) rpe = Math.max(1, Math.min(10, 10 - rir));
    }

    const notes = colMap.notes !== null ? (cells[colMap.notes]?.trim() || null) : null;

    if (reps === null && weightKg === null) { skipped++; continue; } // Leerzeile/Kopfwiederholung
    sets.push({ date, exercise, setIndex, weightKg, reps, rpe, notes });
  }

  if (sets.length === 0) {
    warnings.push("Header erkannt, aber keine gültigen Satz-Zeilen darunter.");
  }
  if (skipped > 0) {
    warnings.push(`${skipped} Zeilen übersprungen (kein Datum/Übung/Werte).`);
  }
  return { sets, skipped, warnings };
}

/** Epley-Formel: geschätztes 1-Rep-Max aus Gewicht × Reps. */
export function e1rm(weightKg: number, reps: number): number {
  if (reps <= 1) return weightKg;
  return weightKg * (1 + reps / 30);
}
