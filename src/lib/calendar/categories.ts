/**
 * Zentrale Kategorie-Definition fuer Kalender-Events: Label, Farbklassen (Grid,
 * Monatschips, Punkte) und die passende Google-Calendar colorId (damit der Termin
 * auch in der echten Google-App die richtige Farbe hat). Eine Quelle fuer alles.
 */
import type { CalendarEvent } from "@/types/domain";

export type EventCategory = "training" | "private" | "work" | "other";

export const CATEGORY_ORDER: EventCategory[] = ["training", "private", "work", "other"];

export const CATEGORY_META: Record<EventCategory, {
  label: string;
  colorId: string;   // Google Calendar colorId
  block: string;     // Grid-Block
  chip: string;      // Monatsansicht-Chip
  dot: string;       // kleiner Punkt
}> = {
  training: {
    label: "Training",
    colorId: "10", // Basil (gruen)
    block: "bg-emerald-500/25 border-emerald-400/70 hover:bg-emerald-500/35",
    chip: "bg-emerald-500/20 text-emerald-100 border-emerald-400/40",
    dot: "bg-emerald-400",
  },
  private: {
    label: "Privat",
    colorId: "9", // Blueberry (blau)
    block: "bg-sky-500/25 border-sky-400/60 hover:bg-sky-500/35",
    chip: "bg-sky-500/20 text-sky-100 border-sky-400/40",
    dot: "bg-sky-400",
  },
  work: {
    label: "Arbeit",
    colorId: "6", // Tangerine (orange)
    block: "bg-amber-500/25 border-amber-400/60 hover:bg-amber-500/35",
    chip: "bg-amber-500/20 text-amber-100 border-amber-400/40",
    dot: "bg-amber-400",
  },
  other: {
    label: "Sonstiges",
    colorId: "3", // Grape (violett)
    block: "bg-violet-500/25 border-violet-400/60 hover:bg-violet-500/35",
    chip: "bg-violet-500/20 text-violet-100 border-violet-400/40",
    dot: "bg-violet-400",
  },
};

export function isCategory(v: unknown): v is EventCategory {
  return typeof v === "string" && v in CATEGORY_META;
}

/** Kategorie eines Events bestimmen — explizite category, sonst aus Herkunft ableiten. */
export function categoryOf(ev: Pick<CalendarEvent, "category" | "coachManaged" | "accountKind">): EventCategory {
  if (isCategory(ev.category)) return ev.category;
  if (ev.coachManaged) return "training";
  if (ev.accountKind === "BUSINESS") return "work";
  return "private";
}
