"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils/cn";
import type { GoalNode } from "@/lib/goals/progress";
import type { LongTermGoalOption } from "@/lib/goals/load";
import { GOAL_ICONS, GOAL_COLORS, AREA_COLOR } from "./goal-icons";
import type { GoalInput } from "./use-goals";

const AREAS: { value: GoalNode["area"]; label: string }[] = [
  { value: "PRIVATE", label: "Privat" },
  { value: "FH", label: "FH" },
  { value: "BUSINESS", label: "Business" },
];

/**
 * Inline-Formular fuer ein Ziel (kein Modal: es klappt dort auf, wo du gerade bist).
 * `compact` = nur Titel + Datum, fuer Etappen.
 */
export function GoalForm({
  initial,
  defaultArea = "PRIVATE",
  longTermGoals,
  compact = false,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: GoalNode;
  defaultArea?: GoalNode["area"];
  longTermGoals: LongTermGoalOption[];
  compact?: boolean;
  submitLabel: string;
  pending?: boolean;
  onSubmit: (input: GoalInput & { title: string }) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = React.useState(initial?.title ?? "");
  const [area, setArea] = React.useState<GoalNode["area"]>(initial?.area ?? defaultArea);
  const [description, setDescription] = React.useState(initial?.description ?? "");
  const [icon, setIcon] = React.useState(initial?.icon ?? "target");
  const [color, setColor] = React.useState<string | null>(initial?.color ?? null);
  const [targetDate, setTargetDate] = React.useState(initial?.targetDate ?? "");
  const [sportId, setSportId] = React.useState(initial?.longTermGoalId ?? "none");
  const [more, setMore] = React.useState(!compact);

  const accent = color ?? AREA_COLOR[area];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onSubmit({
      title: title.trim(),
      targetDate: targetDate || null,
      ...(more
        ? {
            area,
            description: description.trim() || null,
            icon,
            color,
            longTermGoalId: sportId === "none" ? null : sportId,
          }
        : {}),
    });
  };

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      className="space-y-3 rounded-lg border border-border bg-surface-2 p-3"
    >
      <div className="flex flex-col sm:flex-row gap-2">
        <Input
          autoFocus
          aria-label="Titel"
          placeholder={compact ? "Etappe, z. B. Lebenslauf aktualisieren" : "Ziel, z. B. FH abschließen"}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          className="flex-1"
        />
        <Input
          type="date"
          aria-label="Zieldatum"
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
          className="sm:w-40"
        />
      </div>

      {more && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-muted-foreground" htmlFor="goal-area">
                Bereich
              </label>
              <Select value={area} onValueChange={(v) => setArea(v as GoalNode["area"])}>
                <SelectTrigger id="goal-area">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AREAS.map((a) => (
                    <SelectItem key={a.value} value={a.value}>
                      {a.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground" htmlFor="goal-sport">
                Mit Sportziel verknüpfen
              </label>
              <Select value={sportId} onValueChange={setSportId}>
                <SelectTrigger id="goal-sport">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Keins</SelectItem>
                  {longTermGoals.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground" htmlFor="goal-why">
              Warum ist dir das wichtig?
            </label>
            <Textarea
              id="goal-why"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ein Satz reicht. Den liest du, wenn es zäh wird."
            />
          </div>

          <fieldset>
            <legend className="text-xs text-muted-foreground mb-1.5">Symbol und Farbe</legend>
            <div className="flex flex-wrap gap-1">
              {Object.entries(GOAL_ICONS).map(([key, { icon: Icon, label }]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setIcon(key)}
                  aria-label={label}
                  aria-pressed={icon === key}
                  title={label}
                  className={cn(
                    "h-8 w-8 rounded-md flex items-center justify-center border transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    icon === key
                      ? "border-transparent bg-card"
                      : "border-transparent text-muted-foreground hover:text-foreground hover:bg-card",
                  )}
                  style={icon === key ? { color: accent, boxShadow: `inset 0 0 0 1px ${accent}` } : undefined}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
            <div className="flex gap-1.5 mt-2">
              <button
                type="button"
                onClick={() => setColor(null)}
                aria-pressed={color === null}
                className={cn(
                  "h-6 px-2 rounded-full text-[11px] border",
                  color === null ? "border-foreground/60 text-foreground" : "border-border text-muted-foreground",
                )}
              >
                Bereichsfarbe
              </button>
              {GOAL_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Farbe ${c}`}
                  aria-pressed={color === c}
                  className={cn(
                    "h-6 w-6 rounded-full border-2 transition-transform",
                    color === c ? "border-foreground scale-110" : "border-transparent",
                  )}
                  style={{ background: c }}
                />
              ))}
            </div>
          </fieldset>
        </>
      )}

      <div className="flex items-center justify-between gap-2">
        {compact ? (
          <button
            type="button"
            onClick={() => setMore((m) => !m)}
            className="text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
          >
            {more ? "Weniger Optionen" : "Mehr Optionen"}
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Abbrechen
          </Button>
          <Button type="submit" size="sm" disabled={pending || !title.trim()}>
            {pending ? "Speichert …" : submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}
