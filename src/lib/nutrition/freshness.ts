/** Wie alt ist der letzte MyFitnessPal-Eintrag? Aelter als gestern = nicht aktuell. */
export function entryAge(dateKey: string, now = new Date()): { daysAgo: number; stale: boolean; label: string } {
  const [y, m, d] = dateKey.split("-").map(Number);
  const entry = Date.UTC(y, m - 1, d);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const daysAgo = Math.round((today - entry) / 86400000);
  const label = daysAgo <= 0 ? "heute" : daysAgo === 1 ? "gestern" : `vor ${daysAgo} Tagen`;
  return { daysAgo, stale: daysAgo > 1, label };
}
