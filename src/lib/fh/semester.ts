/** Semester-Rechnung fuer den FH-Zielbaum (rein, ohne DB). */

/** Studienbeginn (Wintersemester) und Dauer. Single-User-App: hier fest hinterlegt. */
export const STUDY = { startYear: 2026, semesters: 6, ectsPerSemester: 30 };

/** 1-basiertes Semester zu einem Datum (WS: Sep-Feb, SS: Maerz-Aug), begrenzt auf 1..N. */
export function semesterOf(d: Date): number {
  const m = (d.getFullYear() - STUDY.startYear) * 12 + (d.getMonth() - 8); // 0 = Sep des Startjahres
  return Math.min(STUDY.semesters, Math.max(1, Math.floor(m / 6) + 1));
}

export function semesterInfo(n: number) {
  const winter = n % 2 === 1;
  const y = STUDY.startYear + Math.floor((n - 1) / 2);
  const label = winter ? `WS ${String(y).slice(2)}/${String(y + 1).slice(2)}` : `SS ${String(y + 1).slice(2)}`;
  const start = winter ? new Date(Date.UTC(y, 8, 1)) : new Date(Date.UTC(y + 1, 2, 1));
  const end = winter ? new Date(Date.UTC(y + 1, 0, 31, 12)) : new Date(Date.UTC(y + 1, 5, 30, 12));
  const title = n === STUDY.semesters ? `${n}. Semester + Bachelorarbeit` : `${n}. Semester`;
  return { title, label, start, end };
}

