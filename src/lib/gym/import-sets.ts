/**
 * Gemeinsame Import-Logik fuer StrengthSets (genutzt von /api/gym/import und
 * dem Gmail-Auto-Import). Idempotent: alle Saetze der im Import vorkommenden
 * Tage werden geloescht und neu geschrieben.
 */
import { prisma } from "@/lib/db/prisma";
import type { ParsedSet } from "./parse-alpha";

export interface ImportSummary {
  imported: number;
  days: number;
  exercises: number;
}

export async function importParsedSets(sets: ParsedSet[]): Promise<ImportSummary> {
  const dates = [...new Set(sets.map((s) => s.date))];

  await prisma.$transaction([
    prisma.strengthSet.deleteMany({
      where: {
        source: "alpha-progression",
        date: { in: dates.map((d) => new Date(d + "T00:00:00Z")) },
      },
    }),
    prisma.strengthSet.createMany({
      data: sets.map((s) => ({
        date: new Date(s.date + "T00:00:00Z"),
        exercise: s.exercise,
        setIndex: s.setIndex,
        weightKg: s.weightKg,
        reps: s.reps,
        rpe: s.rpe,
        notes: s.notes,
        source: "alpha-progression",
      })),
    }),
  ]);

  return {
    imported: sets.length,
    days: dates.length,
    exercises: [...new Set(sets.map((s) => s.exercise))].length,
  };
}
