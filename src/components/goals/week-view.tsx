"use client";

/**
 * Wochenansicht der Ziele: alles, was diese Woche faellig ist (Etappen mit
 * Zieldatum + verknuepfte ToDos), getrennt nach Privat und FH/Beruflich,
 * Tag fuer Tag. Wochenziele sind normale Etappen mit Zieldatum in der Woche —
 * dieselben Daten wie auf der Karte, nur nach Zeit statt nach Struktur sortiert.
 */
import * as React from "react";
import {
  addDays, addWeeks, endOfWeek, format, getISOWeek, isSameDay, isWithinInterval, parseISO, startOfDay, startOfWeek,
} from "date-fns";
import { de } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TodoCheckbox } from "@/components/ui/todo-checkbox";
import { cn } from "@/lib/utils/cn";
import { pathTo, useGoalActions, type GoalNode } from "./use-goals";
import { goalColor } from "./goal-icons";

type Side = "privat" | "beruflich";
const SIDE_AREAS: Record<Side, GoalNode["area"][]> = { privat: ["PRIVATE"], beruflich: ["FH", "BUSINESS"] };
const SIDE_TITLE: Record<Side, string> = { privat: "Privat", beruflich: "FH & Beruflich" };

interface Item {
  key: string;
  kind: "goal" | "todo";
  id: string;
  title: string;
  done: boolean;
  date: Date;
  goal: GoalNode;       // die Etappe selbst bzw. die Etappe, an der das ToDo haengt
  root: GoalNode;
  trail: string;
}

function collect(goals: GoalNode[], byId: Map<string, GoalNode>, side: Side) {
  const items: Item[] = [];
  for (const g of goals) {
    if (!SIDE_AREAS[side].includes(g.area)) continue;
    const path = pathTo(byId, g.id);
    const root = path[0] ?? g;
    const trail = path.slice(0, -1).map((p) => p.title).join(" › ");
    // Hauptziele selbst sind keine Wochenaufgabe; Knoten mit Unterzielen auch nicht
    if (g.parentId && g.childIds.length === 0 && g.targetDate) {
      items.push({
        key: `g:${g.id}`, kind: "goal", id: g.id, title: g.title, done: g.done,
        date: parseISO(g.targetDate), goal: g, root, trail,
      });
    }
    for (const t of g.todos) {
      if (!t.dueDate) continue;
      items.push({
        key: `t:${t.id}`, kind: "todo", id: t.id, title: t.title, done: t.done,
        date: parseISO(t.dueDate), goal: g, root, trail: path.map((p) => p.title).join(" › "),
      });
    }
  }
  return items;
}

function ItemRow({ item }: { item: Item }) {
  const { update, toggleTodo } = useGoalActions();
  const color = goalColor(item.root);
  return (
    <li className="flex items-start gap-2.5 py-1.5">
      <TodoCheckbox
        className="mt-0.5"
        checked={item.done}
        onCheck={(done) =>
          item.kind === "goal" ? update.mutate({ id: item.id, done }) : toggleTodo.mutate({ todoId: item.id, done })
        }
        aria-label={`${item.title} erledigen`}
      />
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm leading-snug", item.done && "text-muted-foreground line-through")}>
          {item.title}
          {item.kind === "todo" && <span className="ml-1.5 text-[11px] text-muted-foreground">ToDo</span>}
        </p>
        {item.trail && (
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
            {item.trail}
          </p>
        )}
      </div>
    </li>
  );
}

function AddWeekGoal({ side, goals, byId, days }: { side: Side; goals: GoalNode[]; byId: Map<string, GoalNode>; days: Date[] }) {
  const { create } = useGoalActions();
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const parents = React.useMemo(
    () => goals
      .filter((g) => SIDE_AREAS[side].includes(g.area) && !g.done && (g.parentId === null || g.childIds.length > 0))
      .map((g) => ({ id: g.id, label: pathTo(byId, g.id).map((p) => p.title).join(" › ") }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [goals, byId, side],
  );
  const today = startOfDay(new Date());
  const defaultDay = days.find((d) => d >= today) ?? days[days.length - 1];
  const [parentId, setParentId] = React.useState(parents[0]?.id ?? "");
  const [day, setDay] = React.useState(format(defaultDay, "yyyy-MM-dd"));

  if (parents.length === 0) {
    return <p className="text-xs text-muted-foreground">Leg zuerst auf der Karte ein {SIDE_TITLE[side]}-Ziel an.</p>;
  }
  if (!open) {
    return (
      <Button size="sm" variant="ghost" className="-ml-2" onClick={() => setOpen(true)}>
        <Plus className="mr-1 h-4 w-4" /> Wochenziel
      </Button>
    );
  }
  const field = "h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <form
      className="space-y-2 rounded-lg border border-border bg-background p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim() || !parentId) return;
        create.mutate(
          { title: title.trim(), parentId, targetDate: day },
          { onSuccess: () => { setTitle(""); setOpen(false); } },
        );
      }}
    >
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Was willst du diese Woche schaffen?" className={cn(field, "w-full")} />
      <div className="flex flex-wrap gap-2">
        <select value={parentId} onChange={(e) => setParentId(e.target.value)} className={cn(field, "min-w-0 flex-1")} aria-label="Gehört zu Ziel">
          {parents.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <select value={day} onChange={(e) => setDay(e.target.value)} className={field} aria-label="Bis wann">
          {days.map((d) => (
            <option key={d.toISOString()} value={format(d, "yyyy-MM-dd")}>{format(d, "EEE d.M.", { locale: de })}</option>
          ))}
        </select>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Abbrechen</Button>
        <Button type="submit" size="sm" disabled={!title.trim() || create.isPending}>Anlegen</Button>
      </div>
    </form>
  );
}

function SideColumn({
  side, goals, byId, days, weekStart, weekEnd, isCurrent,
}: {
  side: Side; goals: GoalNode[]; byId: Map<string, GoalNode>; days: Date[];
  weekStart: Date; weekEnd: Date; isCurrent: boolean;
}) {
  const all = React.useMemo(() => collect(goals, byId, side), [goals, byId, side]);
  const inWeek = all.filter((i) => isWithinInterval(i.date, { start: weekStart, end: weekEnd }));
  const overdue = isCurrent ? all.filter((i) => !i.done && i.date < startOfDay(new Date())  && i.date < weekStart) : [];
  const done = inWeek.filter((i) => i.done).length;
  const today = new Date();

  return (
    <section className="rounded-xl border border-border bg-card" aria-labelledby={`week-${side}`}>
      <div className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-3.5">
        <h2 id={`week-${side}`} className="text-sm font-semibold">{SIDE_TITLE[side]}</h2>
        <span className="font-data text-xs text-muted-foreground">{done}/{inWeek.length} erledigt</span>
      </div>
      {inWeek.length > 0 && (
        <div className="h-1 bg-secondary">
          <div className="h-full bg-primary transition-all" style={{ width: `${(done / inWeek.length) * 100}%` }} />
        </div>
      )}
      <div className="space-y-4 p-5">
        {overdue.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-amber-700">Noch offen von früher</p>
            <ul>{overdue.slice(0, 6).map((i) => <ItemRow key={i.key} item={i} />)}</ul>
          </div>
        )}
        {days.map((d) => {
          const list = inWeek.filter((i) => isSameDay(i.date, d));
          const isToday = isSameDay(d, today);
          return (
            <div key={d.toISOString()} className={cn(list.length === 0 && !isToday && "opacity-60")}>
              <p className={cn("text-xs uppercase tracking-wide", isToday ? "font-semibold text-primary" : "text-muted-foreground")}>
                {format(d, "EEEE d.M.", { locale: de })}{isToday && " · heute"}
              </p>
              {list.length > 0 ? (
                <ul>{list.map((i) => <ItemRow key={i.key} item={i} />)}</ul>
              ) : (
                <p className="py-1 text-xs text-muted-foreground">–</p>
              )}
            </div>
          );
        })}
        <AddWeekGoal key={weekStart.toISOString()} side={side} goals={goals} byId={byId} days={days} />
      </div>
    </section>
  );
}

export function WeekView({
  goals, byId, sides,
}: { goals: GoalNode[]; byId: Map<string, GoalNode>; sides: Side[] }) {
  const [offset, setOffset] = React.useState(0);
  const weekStart = startOfWeek(addWeeks(new Date(), offset), { weekStartsOn: 1 });
  const weekEnd = endOfWeek(weekStart, { weekStartsOn: 1 });
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setOffset((o) => o - 1)} aria-label="Vorige Woche">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="outline" onClick={() => setOffset((o) => o + 1)} aria-label="Nächste Woche">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <p className="text-sm font-medium">
          KW {getISOWeek(weekStart)} · {format(weekStart, "d.M.")} – {format(weekEnd, "d.M.yyyy")}
        </p>
        {offset !== 0 && (
          <Button size="sm" variant="ghost" onClick={() => setOffset(0)}>Diese Woche</Button>
        )}
      </div>
      <div className={cn("grid items-start gap-4 lg:gap-6", sides.length > 1 && "lg:grid-cols-2")}>
        {sides.map((s) => (
          <SideColumn
            key={s}
            side={s}
            goals={goals}
            byId={byId}
            days={days}
            weekStart={weekStart}
            weekEnd={weekEnd}
            isCurrent={offset === 0}
          />
        ))}
      </div>
    </div>
  );
}
