"use client";

import { cn } from "@/lib/utils/cn";
import type { GoalNode } from "@/lib/goals/progress";

/**
 * Etappenleiste: ein Segment pro direkter Etappe (Breite = Gewicht), gefuellt nach
 * deren Fortschritt. Die naechste offene Etappe ist markiert. Ohne Etappen eine
 * einfache Leiste. Zeigt so auf einen Blick, WO auf dem Weg du stehst — nicht nur wie weit.
 */
export function StageTrack({
  goal,
  byId,
  color,
  size = "md",
  className,
}: {
  goal: GoalNode;
  byId: Map<string, GoalNode>;
  color: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const stages = goal.childIds.map((id) => byId.get(id)).filter(Boolean) as GoalNode[];
  const h = size === "lg" ? "h-3" : size === "sm" ? "h-1.5" : "h-2";
  const nextChild = stages.find((s) => !s.done)?.id;

  if (stages.length === 0) {
    return (
      <div className={cn("w-full rounded-full bg-muted overflow-hidden", h, className)} aria-hidden>
        <div
          className="h-full rounded-full transition-[width] duration-300 ease-out"
          style={{ width: `${goal.progress * 100}%`, background: color }}
        />
      </div>
    );
  }

  return (
    <div className={cn("flex w-full gap-1", className)} aria-hidden>
      {stages.map((s) => (
        <div
          key={s.id}
          title={`${s.title} · ${Math.round(s.progress * 100)} %`}
          className={cn(
            "relative rounded-full bg-muted overflow-hidden",
            h,
            s.id === nextChild && !goal.done && "outline outline-1 outline-offset-1",
          )}
          style={{ flexGrow: Math.max(1, s.weight), flexBasis: 0, outlineColor: s.id === nextChild ? color : undefined }}
        >
          <div
            className="h-full transition-[width] duration-300 ease-out"
            style={{ width: `${s.progress * 100}%`, background: color, opacity: s.done ? 1 : 0.75 }}
          />
        </div>
      ))}
    </div>
  );
}
