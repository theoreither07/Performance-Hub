"use client";

import * as React from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ListPlus,
  Plus,
  Trash2,
  Check,
  CornerDownRight,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { TodoCheckbox } from "@/components/ui/todo-checkbox";
import type { GoalNode } from "@/lib/goals/progress";
import type { LongTermGoalOption } from "@/lib/goals/load";
import { useGoalActions } from "./use-goals";
import { GoalForm } from "./goal-form";
import { dueLabel, pct } from "./format";

/**
 * Die Route eines Ziels: Etappen als Stationen auf einer senkrechten Linie.
 * Erledigt = gefuellte Station, naechster Schritt = Station in Zielfarbe mit Ring,
 * offen = hohle Station. Unter-Etappen haengen eingerueckt an ihrer Station.
 */
export function GoalRoute({
  parent,
  byId,
  color,
  nextStepId,
  longTermGoals,
}: {
  parent: GoalNode;
  byId: Map<string, GoalNode>;
  color: string;
  nextStepId: string | null;
  longTermGoals: LongTermGoalOption[];
}) {
  const stages = parent.childIds.map((id) => byId.get(id)).filter(Boolean) as GoalNode[];
  return (
    <div>
      {stages.length > 0 && (
        <ol className="relative">
          {stages.map((s, i) => (
            <Station
              key={s.id}
              goal={s}
              byId={byId}
              color={color}
              nextStepId={nextStepId}
              longTermGoals={longTermGoals}
              isFirst={i === 0}
              isLast={i === stages.length - 1}
              level={0}
            />
          ))}
        </ol>
      )}
      <AddStage parent={parent} longTermGoals={longTermGoals} level={0} isEmpty={stages.length === 0} />
    </div>
  );
}

function Station({
  goal,
  byId,
  color,
  nextStepId,
  longTermGoals,
  isFirst,
  isLast,
  level,
}: {
  goal: GoalNode;
  byId: Map<string, GoalNode>;
  color: string;
  nextStepId: string | null;
  longTermGoals: LongTermGoalOption[];
  isFirst: boolean;
  isLast: boolean;
  level: number;
}) {
  const { update, remove, makeTodo, toggleTodo } = useGoalActions();
  const kids = goal.childIds.map((id) => byId.get(id)).filter(Boolean) as GoalNode[];
  const hasKids = kids.length > 0;
  const containsNext = Boolean(nextStepId) && (goal.id === nextStepId || isAncestorOf(goal, nextStepId!, byId));
  const isNext = goal.id === nextStepId;
  // Offen: Aeste mit dem naechsten Schritt und offene Aeste der ersten zwei Ebenen
  const [open, setOpen] = React.useState(containsNext || (!goal.done && level < 1));
  const [adding, setAdding] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const due = dueLabel(goal.targetDate);

  React.useEffect(() => {
    if (containsNext) setOpen(true);
  }, [containsNext]);

  return (
    <li className="relative pl-8">
      {/* Linie: verbindet die Stationen einer Ebene */}
      <span
        aria-hidden
        className={cn("absolute left-[11px] w-px bg-border", isFirst ? "top-4" : "top-0", isLast ? "h-4" : "bottom-0")}
      />
      {/* Station */}
      <span aria-hidden className="absolute left-[5px] top-[9px]">
        {goal.done ? (
          <span className="flex h-[14px] w-[14px] items-center justify-center rounded-full" style={{ background: color }}>
            <Check className="h-2.5 w-2.5 text-background" strokeWidth={3} />
          </span>
        ) : isNext ? (
          <span
            className="block h-[14px] w-[14px] rounded-full border-2 bg-background"
            style={{ borderColor: color, boxShadow: `0 0 0 3px ${color}33` }}
          />
        ) : (
          <span className="block h-[14px] w-[14px] rounded-full border-2 border-muted-foreground/50 bg-background" />
        )}
      </span>

      <div
        className={cn(
          "group rounded-md px-2 py-1.5 -mx-2",
          isNext && "bg-accent/60",
        )}
      >
        <div className="flex items-start gap-2">
          {!hasKids && (
            <TodoCheckbox
              className="mt-0.5 h-[18px] w-[18px]"
              checked={goal.done}
              onCheck={(done) => update.mutate({ id: goal.id, done })}
              aria-label={`${goal.title} ${goal.done ? "wieder öffnen" : "erledigen"}`}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              {hasKids ? (
                <button
                  type="button"
                  onClick={() => setOpen((o) => !o)}
                  aria-expanded={open}
                  className="inline-flex items-baseline gap-1 text-left font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                >
                  {open ? (
                    <ChevronDown className="h-3.5 w-3.5 self-center shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 self-center shrink-0 text-muted-foreground" />
                  )}
                  <span className={cn(goal.done && "text-muted-foreground")}>{goal.title}</span>
                </button>
              ) : (
                <span className={cn("text-sm", goal.done && "text-muted-foreground line-through decoration-1")}>
                  {goal.title}
                </span>
              )}
              {isNext && (
                <span className="text-[11px] font-medium" style={{ color }}>
                  Nächster Schritt
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap gap-x-2">
              {hasKids && (
                <span className="font-data tabular-nums">
                  {pct(goal.progress)} · {goal.leafDone}/{goal.leafCount}
                </span>
              )}
              {due && !goal.done && <span className={cn(due.overdue && "text-destructive")}>{due.text}</span>}
              {goal.sport && (
                <span>
                  {goal.sport.name}
                  {goal.sport.progress != null && ` · ${pct(goal.sport.progress)}`}
                </span>
              )}
              {hasKids && (
                <Link href={`/goals/${goal.id}`} className="hover:text-foreground underline-offset-4 hover:underline">
                  Öffnen
                </Link>
              )}
            </p>

            {goal.todos.length > 0 && (
              <ul className="mt-1.5 space-y-1">
                {goal.todos.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 text-xs">
                    <CornerDownRight className="h-3 w-3 text-muted-foreground shrink-0" aria-hidden />
                    <TodoCheckbox
                      className="h-4 w-4"
                      checked={t.done}
                      onCheck={(done) => toggleTodo.mutate({ todoId: t.id, done })}
                      aria-label={`ToDo ${t.title} ${t.done ? "wieder öffnen" : "erledigen"}`}
                    />
                    <span className={cn(t.done && "line-through text-muted-foreground")}>{t.title}</span>
                    <span className="text-muted-foreground">ToDo</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Aktionen: auf Touch immer sichtbar, mit Maus beim Hover/Fokus */}
          <div className="flex items-center gap-0.5 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
            {confirmDelete ? (
              <>
                <span className="text-xs text-muted-foreground mr-1 hidden sm:inline">
                  {hasKids ? `Mit ${goal.leafCount} Etappen löschen?` : "Löschen?"}
                </span>
                <button
                  type="button"
                  className="h-7 px-2 rounded text-xs bg-destructive text-destructive-foreground"
                  onClick={() => remove.mutate(goal.id)}
                >
                  Löschen
                </button>
                <button
                  type="button"
                  className="h-7 px-2 rounded text-xs hover:bg-accent"
                  onClick={() => setConfirmDelete(false)}
                >
                  Abbrechen
                </button>
              </>
            ) : (
              <>
                <IconAction label="Unter-Etappe hinzufügen" onClick={() => { setAdding(true); setOpen(true); }}>
                  <Plus className="h-3.5 w-3.5" />
                </IconAction>
                {!goal.done && !goal.todos.some((t) => !t.done) && (
                  <IconAction label="Heute als ToDo einplanen" onClick={() => makeTodo.mutate({ id: goal.id })}>
                    <ListPlus className="h-3.5 w-3.5" />
                  </IconAction>
                )}
                <IconAction label="Nach oben" disabled={isFirst} onClick={() => update.mutate({ id: goal.id, moveBy: -1 })}>
                  <ChevronUp className="h-3.5 w-3.5" />
                </IconAction>
                <IconAction label="Nach unten" disabled={isLast} onClick={() => update.mutate({ id: goal.id, moveBy: 1 })}>
                  <ChevronDown className="h-3.5 w-3.5" />
                </IconAction>
                <IconAction label="Löschen" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </IconAction>
              </>
            )}
          </div>
        </div>
      </div>

      {(open || adding) && (hasKids || adding) && (
        <div className="mt-1 mb-2">
          {hasKids && open && (
            <ol>
              {kids.map((k, i) => (
                <Station
                  key={k.id}
                  goal={k}
                  byId={byId}
                  color={color}
                  nextStepId={nextStepId}
                  longTermGoals={longTermGoals}
                  isFirst={i === 0}
                  isLast={i === kids.length - 1}
                  level={level + 1}
                />
              ))}
            </ol>
          )}
          {adding && (
            <AddStage
              parent={goal}
              longTermGoals={longTermGoals}
              level={level + 1}
              isEmpty={false}
              startOpen
              onClose={() => setAdding(false)}
            />
          )}
        </div>
      )}
    </li>
  );
}

function AddStage({
  parent,
  longTermGoals,
  level,
  isEmpty,
  startOpen = false,
  onClose,
}: {
  parent: GoalNode;
  longTermGoals: LongTermGoalOption[];
  level: number;
  isEmpty: boolean;
  startOpen?: boolean;
  onClose?: () => void;
}) {
  const [open, setOpen] = React.useState(startOpen);
  const [round, setRound] = React.useState(0);
  const { create } = useGoalActions();
  const close = () => {
    setOpen(false);
    onClose?.();
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "mt-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground",
          "hover:text-foreground hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        <Plus className="h-4 w-4" />
        {isEmpty ? "Erste Etappe anlegen" : level === 0 ? "Etappe hinzufügen" : "Unter-Etappe hinzufügen"}
      </button>
    );
  }

  return (
    <div className={cn("mt-2", level > 0 && "pl-8")}>
      <GoalForm
        key={round}
        compact
        longTermGoals={longTermGoals}
        submitLabel="Hinzufügen"
        pending={create.isPending}
        onCancel={close}
        onSubmit={(input) =>
          create.mutate(
            { ...input, parentId: parent.id },
            // Formular bleibt offen: mehrere Etappen hintereinander eintippen
            { onSuccess: () => setRound((r) => r + 1) },
          )
        }
      />
    </div>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "h-7 w-7 rounded flex items-center justify-center text-muted-foreground",
        "hover:text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:opacity-30 disabled:pointer-events-none",
      )}
    >
      {children}
    </button>
  );
}

function isAncestorOf(goal: GoalNode, id: string, byId: Map<string, GoalNode>): boolean {
  let cur = byId.get(id);
  const guard = new Set<string>();
  while (cur?.parentId && !guard.has(cur.id)) {
    guard.add(cur.id);
    if (cur.parentId === goal.id) return true;
    cur = byId.get(cur.parentId);
  }
  return false;
}
