"use client";

import * as React from "react";
import Link from "next/link";
import { ListPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TodoCheckbox } from "@/components/ui/todo-checkbox";
import { useGoals, useGoalActions, pathTo, type GoalNode } from "./use-goals";
import { goalColor } from "./goal-icons";

/* ---------- Heute dran: der naechste Schritt jedes offenen Ziels ---------- */

export function NextSteps({
  roots,
  byId,
  title = "Deine nächsten Schritte",
  action,
}: {
  roots: GoalNode[];
  byId: Map<string, GoalNode>;
  title?: string;
  action?: React.ReactNode;
}) {
  const { update, makeTodo } = useGoalActions();
  const steps = roots
    .map((root) => ({ root, step: root.nextStepId ? byId.get(root.nextStepId) : undefined }))
    // Ein Ziel ohne Etappen ist noch kein Schritt fuer heute
    .filter((x): x is { root: GoalNode; step: GoalNode } => Boolean(x.step) && x.step!.id !== x.root.id);

  if (steps.length === 0) return null;

  return (
    <section aria-labelledby="next-steps-h" className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="next-steps-h" className="text-base font-semibold">
          {title}
        </h2>
        {action}
      </div>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {steps.map(({ root, step }) => {
          const color = goalColor(root);
          const trail = pathTo(byId, step.id).slice(0, -1);
          const openTodo = step.todos.find((t) => !t.done);
          return (
            <li key={root.id} className="flex items-start gap-3 px-4 py-3">
              <TodoCheckbox
                className="mt-0.5"
                checked={step.done}
                onCheck={(done) => update.mutate({ id: step.id, done })}
                aria-label={`${step.title} erledigen`}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-snug">{step.title}</p>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">
                  {trail.map((t, i) => (
                    <React.Fragment key={t.id}>
                      {i > 0 && <span aria-hidden> › </span>}
                      <Link
                        href={`/goals/${t.id}`}
                        className="hover:text-foreground underline-offset-4 hover:underline"
                        style={i === 0 ? { color } : undefined}
                      >
                        {t.title}
                      </Link>
                    </React.Fragment>
                  ))}
                </p>
              </div>
              {openTodo ? (
                <span className="shrink-0 text-xs text-muted-foreground mt-0.5">In deinen ToDos</span>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  className="shrink-0 h-7 text-xs"
                  disabled={makeTodo.isPending}
                  onClick={() => makeTodo.mutate({ id: step.id })}
                >
                  <ListPlus className="h-3.5 w-3.5 mr-1" />
                  Heute einplanen
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Dashboard-Widget: naechster Schritt je offenem Ziel. Unsichtbar, solange es keine Ziele gibt. */
export function NextStepsWidget() {
  const { roots, byId, isLoading } = useGoals();
  const open = roots.filter((g) => !g.done && g.nextStepId);
  if (isLoading || open.length === 0) return null;
  return (
    <NextSteps
      roots={open}
      byId={byId}
      title="Für deine Ziele"
      action={
        <Link href="/goals" className="text-xs text-muted-foreground hover:text-foreground">
          Alle Ziele
        </Link>
      }
    />
  );
}
