"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check, ListPlus, Pencil, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TodoCheckbox } from "@/components/ui/todo-checkbox";
import { cn } from "@/lib/utils/cn";
import { celebrateBig } from "@/lib/utils/celebrate";
import { useGoals, useGoalActions, pathTo, type GoalNode } from "@/components/goals/use-goals";
import { GoalForm } from "@/components/goals/goal-form";
import { GoalRoute } from "@/components/goals/goal-route";
import { StageTrack } from "@/components/goals/stage-track";
import { goalColor, goalIcon } from "@/components/goals/goal-icons";
import { dateLabel, dueLabel, pct } from "@/components/goals/format";

const AREA_TEXT: Record<GoalNode["area"], string> = { PRIVATE: "Privat", FH: "FH", BUSINESS: "Business" };

export default function GoalDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { byId, longTermGoals, isLoading } = useGoals();
  const { update, remove, makeTodo, toggleTodo } = useGoalActions();
  const [editing, setEditing] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const goal = byId.get(id);
  const trail = goal ? pathTo(byId, goal.id) : [];
  const root = trail[0];

  // Ziel gerade komplett erreicht → einmal feiern
  const wasDone = React.useRef<boolean | null>(null);
  React.useEffect(() => {
    if (!goal) return;
    if (wasDone.current === false && goal.done && goal.childIds.length > 0) celebrateBig();
    wasDone.current = goal.done;
  }, [goal]);

  if (isLoading) {
    return (
      <div className="space-y-4 max-w-3xl" aria-busy="true">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!goal || !root) {
    return (
      <div className="space-y-4">
        <BackLink href="/goals" label="Alle Ziele" />
        <p className="text-muted-foreground">Dieses Ziel gibt es nicht mehr, vielleicht wurde es gelöscht.</p>
      </div>
    );
  }

  const color = goalColor(root);
  const Icon = goalIcon(goal.icon ?? root.icon);
  const due = dueLabel(goal.targetDate);
  const next = goal.nextStepId ? byId.get(goal.nextStepId) : undefined;
  const nextTrail = next ? pathTo(byId, next.id).slice(trail.length, -1) : [];
  const nextOpenTodo = next?.todos.find((t) => !t.done);
  const parent = goal.parentId ? byId.get(goal.parentId) : undefined;
  const isLeaf = goal.childIds.length === 0;

  return (
    <div className="max-w-3xl space-y-8">
      <nav aria-label="Pfad" className="flex items-center gap-1 text-sm text-muted-foreground flex-wrap">
        <Link href="/goals" className="inline-flex items-center gap-1 hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Ziele
        </Link>
        {trail.slice(0, -1).map((t) => (
          <React.Fragment key={t.id}>
            <span aria-hidden>›</span>
            <Link href={`/goals/${t.id}`} className="hover:text-foreground truncate max-w-[16rem]">
              {t.title}
            </Link>
          </React.Fragment>
        ))}
      </nav>

      {/* Kopf: Ziel, Warum, Fortschritt */}
      <header className="space-y-4">
        {editing ? (
          <GoalForm
            initial={goal}
            longTermGoals={longTermGoals}
            submitLabel="Speichern"
            pending={update.isPending}
            onCancel={() => setEditing(false)}
            onSubmit={(input) => update.mutate({ id: goal.id, ...input }, { onSuccess: () => setEditing(false) })}
          />
        ) : (
          <div className="flex items-start gap-3">
            <Icon className="h-7 w-7 mt-0.5 shrink-0" style={{ color }} aria-hidden />
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold leading-tight text-balance">{goal.title}</h1>
              <p className="text-sm text-muted-foreground mt-1">
                {AREA_TEXT[goal.area]}
                {goal.targetDate && (
                  <>
                    {" · "}
                    <span className={cn(due?.overdue && !goal.done && "text-destructive")}>
                      {dateLabel(goal.targetDate)} ({due?.text})
                    </span>
                  </>
                )}
              </p>
              {goal.description && (
                <p className="mt-3 text-[15px] leading-relaxed max-w-prose whitespace-pre-wrap">{goal.description}</p>
              )}
            </div>
            <div className="flex gap-1 shrink-0">
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label="Ziel bearbeiten">
                <Pencil className="h-4 w-4" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)} aria-label="Ziel löschen">
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {confirmDelete && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm flex flex-wrap items-center gap-3">
            <span className="flex-1 min-w-[12rem]">
              {isLeaf
                ? `„${goal.title}“ löschen?`
                : `„${goal.title}“ mit allen ${goal.leafCount} Etappen löschen? Verknüpfte ToDos bleiben erhalten.`}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
              Abbrechen
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(goal.id, { onSuccess: () => router.push(parent ? `/goals/${parent.id}` : "/goals") })
              }
            >
              Endgültig löschen
            </Button>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              {isLeaf ? (goal.done ? "Erledigt" : "Offen") : `${goal.leafDone} von ${goal.leafCount} Etappen erledigt`}
            </span>
            <span className="font-data text-lg tabular-nums" style={{ color }}>
              {pct(goal.progress)}
            </span>
          </div>
          <StageTrack goal={goal} byId={byId} color={color} size="lg" />
        </div>
      </header>

      {/* Naechster Schritt */}
      {next && !goal.done && (
        <section aria-labelledby="next-h" className="rounded-lg border bg-card p-4" style={{ borderColor: `${color}66` }}>
          <h2 id="next-h" className="text-sm font-medium" style={{ color }}>
            Dein nächster Schritt
          </h2>
          <div className="mt-2 flex items-start gap-3">
            <TodoCheckbox
              className="mt-1"
              checked={next.done}
              onCheck={(done) => update.mutate({ id: next.id, done })}
              aria-label={`${next.title} erledigen`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold leading-snug">{next.title}</p>
              {nextTrail.length > 0 && (
                <p className="text-xs text-muted-foreground mt-1">
                  für {nextTrail.map((t) => t.title).join(" › ")}
                </p>
              )}
              {nextOpenTodo && (
                <p className="text-xs text-muted-foreground mt-1">Steht in deinen ToDos.</p>
              )}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 pl-8">
            <Button size="sm" onClick={() => update.mutate({ id: next.id, done: true })} disabled={update.isPending}>
              <Check className="h-4 w-4 mr-1" /> Erledigt
            </Button>
            {!nextOpenTodo && (
              <Button
                size="sm"
                variant="outline"
                disabled={makeTodo.isPending}
                onClick={() => makeTodo.mutate({ id: next.id })}
              >
                <ListPlus className="h-4 w-4 mr-1" /> Heute als ToDo einplanen
              </Button>
            )}
            {next.id !== goal.id && next.parentId && next.parentId !== goal.id && (
              <Button size="sm" variant="ghost" asChild>
                <Link href={`/goals/${next.parentId}`}>Zur Etappe</Link>
              </Button>
            )}
          </div>
        </section>
      )}

      {goal.done && !isLeaf && (
        <section className="rounded-lg border p-4 text-sm" style={{ borderColor: `${color}66` }}>
          <p className="font-medium" style={{ color }}>
            Erreicht.
          </p>
          <p className="text-muted-foreground mt-1">
            Alle Etappen sind erledigt.{" "}
            {goal.doneAt ? "Du hast es als erreicht markiert." : ""}
          </p>
        </section>
      )}

      {/* Sportziel */}
      {goal.sport && (
        <section aria-labelledby="sport-h" className="rounded-lg border border-border bg-card p-4">
          <h2 id="sport-h" className="text-sm font-medium">
            Verknüpftes Sportziel: {goal.sport.name}
          </h2>
          {goal.sport.progress != null ? (
            <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
              <SportValue label="Start" value={goal.sport.start} unit={goal.sport.unit} />
              <SportValue label="Aktuell" value={goal.sport.current} unit={goal.sport.unit} />
              <SportValue label="Ziel" value={goal.sport.target} unit={goal.sport.unit} />
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground mt-1 max-w-prose">
              Für diesen Zieltyp gibt es keinen automatischen Messwert. Hake die Etappen ab, wenn du sie geschafft
              hast. Gewichts- und VO2max-Ziele rechnen sich aus deinen Garmin- und Gewichtsdaten.
            </p>
          )}
          <Link href="/health/leistung" className="text-xs text-muted-foreground hover:text-foreground mt-3 inline-block">
            Zur Leistungsseite
          </Link>
        </section>
      )}

      {/* Route */}
      <section aria-labelledby="route-h" className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="route-h" className="text-base font-semibold">
            Etappen
          </h2>
          {isLeaf && (
            <span className="text-xs text-muted-foreground">Zu groß für einen Schritt? Zerleg sie weiter.</span>
          )}
        </div>
        <GoalRoute
          parent={goal}
          byId={byId}
          color={color}
          nextStepId={goal.done ? null : goal.nextStepId}
          longTermGoals={longTermGoals}
        />
      </section>

      {/* Eigene ToDos dieses Ziels (wenn es selbst ein Blatt ist) */}
      {isLeaf && goal.todos.length > 0 && (
        <section aria-labelledby="todos-h" className="space-y-2">
          <h2 id="todos-h" className="text-base font-semibold">
            ToDos
          </h2>
          <ul className="space-y-1.5">
            {goal.todos.map((t) => (
              <li key={t.id} className="flex items-center gap-2 text-sm">
                <TodoCheckbox
                  checked={t.done}
                  onCheck={(done) => toggleTodo.mutate({ todoId: t.id, done })}
                  aria-label={`${t.title} ${t.done ? "wieder öffnen" : "erledigen"}`}
                />
                <span className={cn(t.done && "line-through text-muted-foreground")}>{t.title}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isLeaf && goal.done && (
        <Button size="sm" variant="outline" onClick={() => update.mutate({ id: goal.id, done: false })}>
          <Undo2 className="h-4 w-4 mr-1" /> Wieder öffnen
        </Button>
      )}
    </div>
  );
}

function SportValue({ label, value, unit }: { label: string; value: number | null; unit: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-data tabular-nums mt-0.5">
        {value != null ? `${Math.round(value * 10) / 10}${unit ? ` ${unit}` : ""}` : "–"}
      </dd>
    </div>
  );
}

function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="text-sm text-muted-foreground inline-flex items-center gap-1 hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> {label}
    </Link>
  );
}
