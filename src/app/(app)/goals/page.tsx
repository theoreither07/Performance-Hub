"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { CalendarDays, Network, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils/cn";
import { useGoals, useGoalActions, type GoalNode } from "@/components/goals/use-goals";
import { GoalForm } from "@/components/goals/goal-form";
import { GoalMap } from "@/components/goals/goal-map";
import { WeekView } from "@/components/goals/week-view";

type Filter = "alle" | "privat" | "beruflich";
const FILTER_AREAS: Record<Filter, GoalNode["area"][]> = {
  alle: ["PRIVATE", "FH", "BUSINESS"],
  privat: ["PRIVATE"],
  beruflich: ["FH", "BUSINESS"],
};

function GoalsPageInner() {
  const params = useSearchParams();
  const focus = params.get("focus");
  const { roots, byId, longTermGoals, isLoading, isError, refetch, data } = useGoals();
  const { create } = useGoalActions();
  const [filter, setFilter] = React.useState<Filter>("alle");
  const [adding, setAdding] = React.useState(false);
  const [showDone, setShowDone] = React.useState(false);
  const [view, setView] = React.useState<"karte" | "woche">(params.get("view") === "woche" ? "woche" : "karte");

  const visible = roots.filter((g) => FILTER_AREAS[filter].includes(g.area) && (showDone || !g.done));
  // Karte bei Filterwechsel neu einpassen
  const mapKey = `${filter}-${showDone}-${visible.map((r) => r.id).join(",")}`;

  return (
    <div className={cn("flex flex-col gap-3", view === "karte" && "h-[calc(100dvh-10rem)] lg:h-[calc(100dvh-5.5rem)]")}>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-2xl font-semibold tracking-tight">Ziele</h1>
        <div className="flex rounded-lg border border-border bg-card p-0.5 text-sm" role="tablist" aria-label="Ansicht">
          {([["karte", "Karte", Network], ["woche", "Woche", CalendarDays]] as const).map(([v, label, Icon]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1 transition-colors",
                view === v ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
        <div className="flex rounded-lg border border-border bg-card p-0.5 text-sm" role="tablist" aria-label="Bereich">
          {(["alle", "privat", "beruflich"] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "rounded-md px-3 py-1 capitalize transition-colors",
                filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {f}
            </button>
          ))}
        </div>
        {view === "karte" && <label className="ml-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} className="accent-[hsl(var(--primary))]" />
          Erreichte zeigen
        </label>}
        <Button size="sm" className="ml-auto" onClick={() => setAdding((a) => !a)}>
          <Plus className="mr-1 h-4 w-4" /> Hauptziel
        </Button>
      </div>

      {adding && (
        <div className="rounded-xl border border-border bg-card p-4">
          <GoalForm
            defaultArea={filter === "privat" ? "PRIVATE" : filter === "beruflich" ? "FH" : "PRIVATE"}
            longTermGoals={longTermGoals}
            submitLabel="Hauptziel anlegen"
            pending={create.isPending}
            onCancel={() => setAdding(false)}
            onSubmit={(input) => create.mutate({ ...input, parentId: null }, { onSuccess: () => setAdding(false) })}
          />
        </div>
      )}

      {isError && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <span>Ziele konnten nicht geladen werden.</span>
          <Button size="sm" variant="outline" onClick={() => refetch()}>Erneut laden</Button>
        </div>
      )}

      <div className={cn(view === "karte" && "min-h-0 flex-1")}>
        {isLoading ? (
          <Skeleton className={cn("w-full rounded-xl", view === "karte" ? "h-full" : "h-96")} />
        ) : view === "woche" ? (
          <WeekView
            goals={data?.goals ?? []}
            byId={byId}
            sides={filter === "privat" ? ["privat"] : filter === "beruflich" ? ["beruflich"] : ["privat", "beruflich"]}
          />
        ) : visible.length === 0 ? (
          <div className="grid h-full place-items-center rounded-xl border border-dashed border-border p-6 text-center">
            <div className="max-w-sm space-y-2">
              <p className="font-medium">Noch keine Ziele auf der Karte</p>
              <p className="text-sm text-muted-foreground">
                Leg ein Hauptziel an, etwa „FH abschließen“ oder „Duathlon-Landesmeisterschaft“. Es landet groß in der
                Mitte, Unterziele und ToDos wachsen von dort nach außen.
              </p>
              <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
                <Plus className="mr-1 h-4 w-4" /> Erstes Hauptziel
              </Button>
            </div>
          </div>
        ) : (
          <GoalMap key={mapKey} roots={visible} byId={byId} focusId={focus} />
        )}
      </div>
      <p className={cn("hidden text-xs text-muted-foreground", view === "karte" && "sm:block")}>
        Ziehen zum Verschieben, Mausrad oder zwei Finger zum Zoomen. Ziel antippen für Details, Unterziele und ToDos.
      </p>
    </div>
  );
}

export default function GoalsPage() {
  return (
    <React.Suspense fallback={<Skeleton className="h-[70vh] w-full rounded-xl" />}>
      <GoalsPageInner />
    </React.Suspense>
  );
}
