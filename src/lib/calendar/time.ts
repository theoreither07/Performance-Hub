/** Reine Zeit-Helfer fuer die Kalender-UI (Grid + Event-Dialoge). */

export const DURATION_OPTIONS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240];

export const durLabel = (m: number) =>
  m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`;

export const hmToMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
export const minToHm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m) % 60).padStart(2, "0")}`;

export const minFromMidnight = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes(); };
export const durationMin = (s: string, e: string) =>
  Math.max(5, Math.round((new Date(e).getTime() - new Date(s).getTime()) / 60000));

/** ISO (UTC) aus Basistag + Minuten-ab-Mitternacht in lokaler Zeit. */
export function isoAt(baseDay: Date, minutes: number): string {
  const d = new Date(baseDay);
  d.setHours(0, 0, 0, 0);
  return new Date(d.getTime() + minutes * 60000).toISOString();
}
