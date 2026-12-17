"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils/cn";
import { useGoals, useGoalActions, type GoalNode } from "@/components/goals/use-goals";
import { NextSteps } from "@/components/goals/next-steps";
import { GoalForm } from "@/components/goals/goal-form";
import { StageTrack } from "@/components/goals/stage-track";
import { goalColor, goalIcon } from "@/components/goals/goal-icons";
import { dueLabel, pct } from "@/components/goals/format";

type Side = "privat" | "beruflich";
const SIDE_AREAS: Record<Side, GoalNode["area"][]> = {
  privat: ["PRIVATE"],
  beruflich: ["FH", "BUSINESS"],
};

export default function GoalsPage() {
  const { roots, byId, longTermGoals, isLoading, isError, refetch } = useGoals();

  const openRoots = roots.filter((g) => !g.done);
  const doneCount = roots.length - openRoots.length;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Ziele"
        subtitle={
          roots.length > 0
            ? `${openRoots.length} offen${doneCount ? `, ${doneCount} erreicht` : ""}. Jedes Ziel zerlegt bis zum Schritt, den du heute machst.`
            : "Vom großen Ziel bis zum Schritt, den du heute machst."
        }
      />

      {isError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm flex items-center justify-between gap-3">
          <span>Ziele konnten nicht geladen werden. Läuft der Server?</span>
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            Erneut laden
          </Button>
        </div>
      )}

      {isLoading ? (
        <BoardSkeleton />
      ) : (
        <>
          {openRoots.length > 0 && <NextSteps roots={openRoots} byId={byId} />}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-10 gap-y-8">
            <AreaColumn side="privat" roots={roots} byId={byId} longTermGoals={longTermGoals} />
            <AreaColumn side="beruflich" roots={roots} byId={byId} longTermGoals={longTermGoals} />
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Eine Seite des Boards (Privat / Beruflich) ---------- */

function AreaColumn({
  side,
  roots,
  byId,
  longTermGoals,
}: {
  side: Side;
  roots: GoalNode[];
  byId: Map<string, GoalNode>;
  longTermGoals: ReturnType<typeof useGoals>["longTermGoals"];
}) {
  const [adding, setAdding] = React.useState(false);
  const { create } = useGoalActions();
  const goals = roots
    .filter((g) => SIDE_AREAS[side].includes(g.area))
    // erreichte Ziele ans Ende, sonst eigene Reihenfolge
    .sort((a, b) => Number(a.done) - Number(b.done) || a.sortOrder - b.sortOrder);
  const title = side === "privat" ? "Privat" : "Beruflich";

  return (
    <section aria-labelledby={`side-${side}`} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id={`side-${side}`} className="text-base font-semibold">
          {title}
          {goals.length > 0 && (
            <span className="ml-2 text-sm font-normal text-muted-foreground font-data">{goals.length}</span>
          )}
        </h2>
        {!adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5 mr-1" /> Ziel
          </Button>
        )}
      </div>

      {adding && (
        <GoalForm
          defaultArea={side === "privat" ? "PRIVATE" : "FH"}
          longTermGoals={longTermGoals}
          submitLabel="Ziel anlegen"
          pending={create.isPending}
          onCancel={() => setAdding(false)}
          onSubmit={(input) => create.mutate({ ...input, parentId: null }, { onSuccess: () => setAdding(false) })}
        />
      )}

      {goals.length === 0 && !adding ? (
        <EmptySide side={side} onAdd={() => setAdding(true)} />
      ) : (
        <ul className="space-y-2">
          {goals.map((g) => (
            <GoalLane key={g.id} goal={g} byId={byId} />
          ))}
        </ul>
      )}
    </section>
  );
}

function GoalLane({ goal, byId }: { goal: GoalNode; byId: Map<string, GoalNode> }) {
  const color = goalColor(goal);
  const Icon = goalIcon(goal.icon);
  const due = dueLabel(goal.targetDate);
  const next = goal.nextStepId && goal.nextStepId !== goal.id ? byId.get(goal.nextStepId) : undefined;

  return (
    <li>
      <Link
        href={`/goals/${goal.id}`}
        className={cn(
          "group block rounded-lg border border-border bg-card p-4 transition-colors",
          "hover:border-foreground/20 hover:bg-accent/40",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          goal.done && "opacity-60",
        )}
      >
        <div className="flex items-start gap-3">
          <Icon className="h-5 w-5 mt-0.5 shrink-0" style={{ color }} aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-semibold leading-snug truncate">{goal.title}</h3>
              <span className="font-data text-sm tabular-nums shrink-0" style={{ color }}>
                {pct(goal.progress)}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {goal.area === "FH" ? "FH · " : goal.area === "BUSINESS" ? "Business · " : ""}
              {goal.leafCount > 1 || goal.childIds.length > 0
                ? `${goal.leafDone} von ${goal.leafCount} Etappen`
                : "Noch keine Etappen"}
              {due && (
                <span className={cn(due.overdue && !goal.done && "text-destructive")}> · {due.text}</span>
              )}
            </p>
          </div>
        </div>

        <StageTrack goal={goal} byId={byId} color={color} className="mt-3" />

        <div className="mt-3 flex items-center gap-1.5 text-sm">
          {goal.done ? (
            <span className="text-muted-foreground">Erreicht</span>
          ) : next ? (
            <>
              <span className="text-muted-foreground shrink-0">Als Nächstes:</span>
              <span className="truncate">{next.title}</span>
            </>
          ) : (
            <span className="text-muted-foreground">Zerleg das Ziel in Etappen</span>
          )}
          <ArrowRight
            className="h-3.5 w-3.5 ml-auto shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden
          />
        </div>
      </Link>
    </li>
  );
}

function EmptySide({ side, onAdd }: { side: Side; onAdd: () => void }) {
  const example =
    side === "privat"
      ? "Halbmarathon unter 1:40, ein Jahr in Australien, 10 kg Muskelmasse"
      : "FH abschließen, Praktikum bei Red Bull, Auslandssemester";
  return (
    <div className="rounded-lg border border-dashed border-border p-5 text-sm">
      <p className="font-medium">Noch kein {side === "privat" ? "privates" : "berufliches"} Ziel</p>
      <p className="text-muted-foreground mt-1 max-w-prose">
        Leg ein großes Ziel an, zum Beispiel: {example}. Danach zerlegst du es in Etappen, bis der kleinste
        Schritt etwas ist, das du heute tun kannst.
      </p>
      <Button size="sm" variant="outline" className="mt-3" onClick={onAdd}>
        <Plus className="h-3.5 w-3.5 mr-1" /> Erstes Ziel anlegen
      </Button>
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-10 gap-y-8" aria-busy="true" aria-label="Ziele werden geladen">
      {[0, 1].map((c) => (
        <div key={c} className="space-y-3">
          <Skeleton className="h-6 w-28" />
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-[120px] w-full" />
          ))}
        </div>
      ))}
    </div>
  );
}
