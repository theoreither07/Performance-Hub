import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { de } from "date-fns/locale";

/** "noch 12 Tage", "noch 4 Monate", "heute", "seit 3 Tagen fällig" */
export function dueLabel(targetDate: string | null): { text: string; overdue: boolean } | null {
  if (!targetDate) return null;
  const days = differenceInCalendarDays(parseISO(targetDate), new Date());
  if (days === 0) return { text: "heute fällig", overdue: false };
  if (days < 0) {
    const d = -days;
    return { text: d === 1 ? "seit gestern fällig" : `seit ${d} Tagen fällig`, overdue: true };
  }
  if (days === 1) return { text: "morgen fällig", overdue: false };
  if (days < 45) return { text: `noch ${days} Tage`, overdue: false };
  const months = Math.round(days / 30.4);
  if (months < 24) return { text: `noch ${months} Monate`, overdue: false };
  return { text: `bis ${format(parseISO(targetDate), "yyyy")}`, overdue: false };
}

export function dateLabel(targetDate: string): string {
  return format(parseISO(targetDate), "d. MMM yyyy", { locale: de });
}

export function pct(p: number): string {
  return `${Math.round(p * 100)} %`;
}
