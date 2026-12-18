/**
 * Harte Regeln des Wochenplaners, im Code geprueft (die KI haelt sie nicht zuverlaessig ein).
 * Grundlage sind die Markierungen pro Session aus dem Prompt:
 *   hard: true      = intensive Einheit (Schwelle, Intervalle/VO2max, Koppeltraining, Wettkampf)
 *   heavyLegs: true = Hypertrophie-Beintag (schweres Unterkoerper-Training)
 */
import type { WeekDraftPlan } from "@/lib/ai/week-plan-draft-prompt";

type Sess = WeekDraftPlan["days"][number]["sessions"][number] & {
  hard?: boolean;
  heavyLegs?: boolean;
};

export interface CheckOpts {
  /** yyyy-MM-dd; Tage davor werden ignoriert */
  today: string;
  /** feste Struktur mit A/B-Intensitaet: je 1 intensive Rad- und Lauf-Einheit Pflicht */
  requireIntensity: boolean;
}

function nextDay(key: string): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function sport(s: Sess): "run" | "ride" | "brick" | null {
  const sub = (s.cardio?.subType ?? "").toLowerCase();
  const t = `${sub} ${s.title ?? ""}`.toLowerCase();
  if (sub.includes("brick") || /koppel/.test(t)) return "brick";
  if (/ride|cycl|rad|bike/.test(t)) return "ride";
  if (/run|lauf/.test(t)) return "run";
  return null;
}

export function checkWeekSchedule(plan: WeekDraftPlan, opts: CheckOpts): string[] {
  const out: string[] = [];
  const days = (plan.days ?? []).filter((d) => d.date >= opts.today);
  const byDate = new Map(days.map((d) => [d.date, (d.sessions ?? []) as Sess[]]));
  const label = (date: string) => {
    const d = days.find((x) => x.date === date);
    return d ? `${d.dow} ${date}` : date;
  };

  for (const d of days) {
    const sessions = (d.sessions ?? []) as Sess[];
    const hard = sessions.filter((s) => s.hard);
    if (hard.length > 1) out.push(`${label(d.date)}: zwei intensive Einheiten am selben Tag (${hard.map((s) => s.title).join(", ")}).`);

    for (const legs of sessions.filter((s) => s.heavyLegs)) {
      if (hard.length) {
        out.push(`${label(d.date)}: Hypertrophie-Beintag "${legs.title}" am selben Tag wie die intensive Einheit "${hard[0].title}".`);
      }
      const next = byDate.get(nextDay(d.date)) ?? [];
      const nextHard = next.find((s) => s.hard);
      if (nextHard) {
        out.push(`${label(d.date)}: Hypertrophie-Beintag "${legs.title}" direkt vor der intensiven Einheit "${nextHard.title}" (${label(nextDay(d.date))}).`);
      }
    }
  }

  if (opts.requireIntensity) {
    const hard = days.flatMap((d) => (d.sessions ?? []) as Sess[]).filter((s) => s.hard);
    const kinds = new Set(hard.map(sport));
    if (!kinds.has("ride") && !kinds.has("brick")) out.push("Die intensive Rad-Einheit fehlt (laut Wochenstruktur Pflicht, mit hard: true markieren).");
    if (!kinds.has("run") && !kinds.has("brick")) out.push("Die intensive Lauf-Einheit fehlt (laut Wochenstruktur Pflicht, mit hard: true markieren).");
  }
  return out;
}
