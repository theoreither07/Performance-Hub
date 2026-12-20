"use client";

/**
 * Herkunft einer Tagesempfehlung: Badge "Coach" (per MCP vom Claude-Coach gesetzt) oder
 * "Auto" (Algorithmus), bei Coach einklappbar "Algorithmus haette gesagt", bei Auto eine
 * evtl. vorhandene Coach-Notiz aus dem Wochenplan prominent darueber.
 */
import * as React from "react";
import { cn } from "@/lib/utils/cn";

export interface RecLike {
  level?: string;
  headline?: string;
  focus?: string;
  source?: "coach" | "auto";
  autoSuggestion?: { level?: string; headline?: string; focus?: string; reason?: string[]; rationale?: string[] };
  coachNote?: string | null;
}

const LEVEL_DE: Record<string, string> = { recover: "Erholung", easy: "Locker", moderate: "Moderat", hard: "Hart" };

export function SourceBadge({ rec, className }: { rec?: RecLike | null; className?: string }) {
  if (!rec?.source) return null;
  const coach = rec.source === "coach";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider",
        coach ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-muted-foreground",
        className,
      )}
      title={coach ? "Vom Claude-Coach gesetzt" : "Automatisch aus HRV, Schlaf, Belastung"}
    >
      {coach ? "Coach" : "Auto"}
    </span>
  );
}

/** Coach-Notiz (nur bei Auto) ueber der Empfehlung. */
export function CoachNoteBanner({ rec }: { rec?: RecLike | null }) {
  if (!rec || rec.source !== "auto" || !rec.coachNote) return null;
  return (
    <p className="rounded-md border border-primary/30 bg-primary/5 p-2 text-xs whitespace-pre-line">
      <span className="mr-1 font-semibold text-primary">Coach:</span>
      {rec.coachNote}
    </p>
  );
}

/** Bei Coach-Empfehlung: einklappbar, was der Algorithmus gesagt haette. */
export function AutoHint({ rec }: { rec?: RecLike | null }) {
  const [open, setOpen] = React.useState(false);
  if (!rec || rec.source !== "coach" || !rec.autoSuggestion) return null;
  const a = rec.autoSuggestion;
  const why = a.reason ?? a.rationale ?? [];
  return (
    <div className="text-[11px] text-muted-foreground">
      <button type="button" onClick={() => setOpen((o) => !o)} className="underline decoration-dotted hover:text-foreground">
        {open ? "Algorithmus-Hinweis ausblenden" : "Algorithmus hätte gesagt …"}
      </button>
      {open && (
        <p className="mt-1 leading-snug">
          {a.level ? `${LEVEL_DE[a.level] ?? a.level}: ` : ""}{a.headline}
          {a.focus ? ` — ${a.focus}` : ""}
          {why.length ? ` (${why.slice(0, 2).join("; ")})` : ""}
        </p>
      )}
    </div>
  );
}
