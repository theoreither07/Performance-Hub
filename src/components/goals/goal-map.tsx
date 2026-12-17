"use client";

/**
 * Zielkarte: Mindmap mit Hauptzielen in der Mitte, Unterzielen und ToDos nach
 * aussen. Verschieben per Ziehen, Zoomen per Zwei-Finger-Pinch, Mausrad oder
 * Buttons. Antippen eines Knotens oeffnet unten/rechts das Detail-Panel.
 * Knoten gedrueckt halten und ziehen verschiebt ihn samt Unterzielen
 * (gespeichert als Goal.mapDx/mapDy relativ zur automatischen Anordnung).
 */
import * as React from "react";
import Link from "next/link";
import { Check, Maximize2, Minus, Plus, X, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TodoCheckbox } from "@/components/ui/todo-checkbox";
import { cn } from "@/lib/utils/cn";
import { layoutMindmap, type MapNode } from "@/lib/goals/mindmap-layout";
import { goalColor, goalIcon } from "./goal-icons";
import { pathTo, useGoalActions, type GoalNode } from "./use-goals";
import { pct, dueLabel } from "./format";
import { STUDY, semesterInfo } from "@/lib/fh/semester";

/** Wie viel Zeit eines Semesters / des Studiums schon vorbei ist (nur FH-Knoten). */
function timeElapsed(goal: GoalNode, isRoot: boolean): number | null {
  if (goal.area !== "FH") return null;
  let start: Date | null = null;
  let end: Date | null = null;
  const m = /^(\d+)\. Semester/.exec(goal.title);
  if (m) {
    const info = semesterInfo(Number(m[1]));
    start = info.start; end = info.end;
  } else if (isRoot) {
    start = semesterInfo(1).start; end = semesterInfo(STUDY.semesters).end;
  }
  if (!start || !end) return null;
  const t = (Date.now() - start.getTime()) / (end.getTime() - start.getTime());
  return Math.min(1, Math.max(0, t));
}

/* ------------------------------------------------------------------ */
/* Pan & Zoom                                                          */
/* ------------------------------------------------------------------ */

interface View { x: number; y: number; k: number }
const MIN_K = 0.2;
const MAX_K = 2.5;
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));

function usePanZoom(ref: React.RefObject<HTMLDivElement | null>) {
  const [view, setView] = React.useState<View>({ x: 0, y: 0, k: 1 });
  const viewRef = React.useRef(view);
  viewRef.current = view;
  const pointers = React.useRef(new Map<number, { x: number; y: number }>());
  const gesture = React.useRef<{ dist: number; k: number; mx: number; my: number; vx: number; vy: number } | null>(null);
  const moved = React.useRef(false);
  const start = React.useRef<{ x: number; y: number } | null>(null);
  /** true, solange ein Knoten gezogen wird: dann bewegt sich die Karte nicht mit */
  const lock = React.useRef(false);

  const zoomAt = React.useCallback((cx: number, cy: number, nextK: number) => {
    setView((v) => {
      const k = clampK(nextK);
      // Punkt unter (cx, cy) bleibt stehen
      return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k };
    });
  }, []);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const local = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const inUi = (e: Event) => (e.target as HTMLElement | null)?.closest?.("[data-nopan]") != null;
    const onWheel = (e: WheelEvent) => {
      if (inUi(e)) return;
      e.preventDefault();
      const p = local(e);
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      zoomAt(p.x, p.y, viewRef.current.k * factor);
    };
    const onDown = (e: PointerEvent) => {
      if (inUi(e)) return;
      pointers.current.set(e.pointerId, local(e));
      if (pointers.current.size === 1) {
        moved.current = false;
        start.current = local(e);
      }
      if (pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()];
        gesture.current = {
          dist: Math.hypot(a.x - b.x, a.y - b.y), k: viewRef.current.k,
          mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, vx: viewRef.current.x, vy: viewRef.current.y,
        };
        moved.current = true;
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!pointers.current.has(e.pointerId)) return;
      const prev = pointers.current.get(e.pointerId)!;
      const p = local(e);
      pointers.current.set(e.pointerId, p);
      if (lock.current) return;
      if (pointers.current.size === 2 && gesture.current) {
        const [a, b] = [...pointers.current.values()];
        const g = gesture.current;
        const k = clampK(g.k * (Math.hypot(a.x - b.x, a.y - b.y) / g.dist));
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        // Weltpunkt unter der Start-Mitte folgt der aktuellen Mitte
        const wx = (g.mx - g.vx) / g.k;
        const wy = (g.my - g.vy) / g.k;
        setView({ k, x: mx - wx * k, y: my - wy * k });
        return;
      }
      if (pointers.current.size === 1) {
        if (!moved.current && start.current && Math.hypot(p.x - start.current.x, p.y - start.current.y) > 6) {
          moved.current = true;
          try { el.setPointerCapture(e.pointerId); } catch { /* egal */ }
        }
        if (moved.current) {
          setView((v) => ({ ...v, x: v.x + p.x - prev.x, y: v.y + p.y - prev.y }));
        }
      }
    };
    const onUp = (e: PointerEvent) => {
      pointers.current.delete(e.pointerId);
      if (pointers.current.size < 2) gesture.current = null;
    };
    // Klick nach einem Zieh-Vorgang nicht als Antippen werten
    const onClickCapture = (e: MouseEvent) => {
      if (moved.current) { e.stopPropagation(); e.preventDefault(); moved.current = false; }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("click", onClickCapture, true);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("click", onClickCapture, true);
    };
  }, [ref, zoomAt]);

  return { view, setView, zoomAt, viewRef, lock };
}

/* ------------------------------------------------------------------ */
/* Knoten verschieben (gedrueckt halten, dann ziehen)                  */
/* ------------------------------------------------------------------ */

const HOLD_MS = 400;
const HOLD_SLOP = 8;

interface LiveDrag { id: string; dx: number; dy: number }

/**
 * Knoten kurz gedrueckt halten -> er "hebt ab" (Vibration), dann folgt er dem
 * Finger/der Maus. Bewegt man sich vor Ablauf der Haltezeit, ist es ein normales
 * Verschieben der Karte. Gespeichert wird die Verschiebung relativ zur
 * automatischen Position; Unterziele wandern mit.
 */
function useNodeDrag({
  viewRef, lock, onDrop,
}: {
  viewRef: React.RefObject<View>;
  lock: React.MutableRefObject<boolean>;
  onDrop: (id: string, dx: number, dy: number) => void;
}) {
  const [live, setLive] = React.useState<LiveDrag | null>(null);
  const [holding, setHolding] = React.useState<string | null>(null);
  const suppressClick = React.useRef(false);
  const cleanup = React.useRef<(() => void) | null>(null);

  React.useEffect(() => () => cleanup.current?.(), []);

  const onPointerDown = (e: React.PointerEvent, goal: GoalNode) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    cleanup.current?.();
    const el = e.currentTarget as HTMLElement;
    const st = {
      pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, active: false,
      baseDx: goal.mapDx ?? 0, baseDy: goal.mapDy ?? 0, last: null as LiveDrag | null,
    };
    setHolding(goal.id);

    const end = (commit: boolean) => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("pointerdown", otherDown);
      cleanup.current = null;
      lock.current = false;
      setHolding(null);
      if (!st.active) return;
      // Der Klick nach dem Loslassen soll kein Antippen (Detail-Panel) ausloesen
      suppressClick.current = true;
      window.setTimeout(() => { suppressClick.current = false; }, 80);
      const last = st.last;
      if (commit && last && (last.dx !== st.baseDx || last.dy !== st.baseDy)) {
        onDrop(goal.id, Math.round(last.dx), Math.round(last.dy));
      }
      setLive(null);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== st.pointerId) return;
      const dx = ev.clientX - st.sx;
      const dy = ev.clientY - st.sy;
      if (!st.active) {
        // Vor Ablauf der Haltezeit bewegt -> Karte verschieben, nicht den Knoten
        if (Math.hypot(dx, dy) > HOLD_SLOP) end(false);
        return;
      }
      const k = viewRef.current?.k || 1;
      st.last = { id: goal.id, dx: st.baseDx + dx / k, dy: st.baseDy + dy / k };
      setLive(st.last);
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === st.pointerId) end(true); };
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === st.pointerId) end(false); };
    // Zweiter Finger (Pinch-Zoom) bricht das Halten ab
    const otherDown = (ev: PointerEvent) => { if (ev.pointerId !== st.pointerId && !st.active) end(false); };

    const timer = window.setTimeout(() => {
      st.active = true;
      lock.current = true;
      setHolding(null);
      st.last = { id: goal.id, dx: st.baseDx, dy: st.baseDy };
      setLive(st.last);
      try { el.setPointerCapture(st.pointerId); } catch { /* egal */ }
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try { navigator.vibrate(15); } catch { /* egal */ }
      }
    }, HOLD_MS);

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("pointerdown", otherDown);
    cleanup.current = () => end(false);
  };

  return { live, holding, onPointerDown, wasDrag: () => suppressClick.current };
}

/** Verschiebung jedes Ziels inkl. aller Vorfahren (Unterziele wandern mit). */
function useOffsets(byId: Map<string, GoalNode>, live: LiveDrag | null) {
  return React.useMemo(() => {
    const cache = new Map<string, { x: number; y: number }>();
    const get = (id: string, depth = 0): { x: number; y: number } => {
      const hit = cache.get(id);
      if (hit) return hit;
      const g = byId.get(id);
      if (!g || depth > 50) return { x: 0, y: 0 };
      const own = live?.id === id ? { x: live.dx, y: live.dy } : { x: g.mapDx ?? 0, y: g.mapDy ?? 0 };
      const up = g.parentId ? get(g.parentId, depth + 1) : { x: 0, y: 0 };
      const r = { x: own.x + up.x, y: own.y + up.y };
      cache.set(id, r);
      return r;
    };
    return get;
  }, [byId, live]);
}

/* ------------------------------------------------------------------ */
/* Knoten                                                              */
/* ------------------------------------------------------------------ */

function edgePath(a: { x: number; y: number }, b: { x: number; y: number }) {
  // sanft geschwungene Kurve: Kontrollpunkt leicht seitlich der Geraden
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return `M ${a.x} ${a.y} Q ${mx - dy * 0.12} ${my + dx * 0.12} ${b.x} ${b.y}`;
}

function GoalBubble({
  goal, root, depth, isNext, selected, onSelect,
}: {
  goal: GoalNode; root: GoalNode; depth: number; isNext: boolean; selected: boolean; onSelect: () => void;
}) {
  const color = goalColor(root);
  const Icon = goalIcon(goal.icon ?? (depth === 0 ? root.icon : null));
  if (depth === 0) {
    return (
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          "flex h-40 w-40 flex-col items-center justify-center gap-1.5 rounded-full border-[3px] bg-card p-4 text-center shadow-sm transition-shadow",
          "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/30",
          selected && "shadow-lg ring-4 ring-ring/20",
        )}
        style={{ borderColor: color }}
      >
        <Icon className="h-6 w-6" style={{ color }} />
        <span className="line-clamp-2 text-[15px] font-semibold leading-tight">{goal.title}</span>
        <span className="font-data text-xs text-muted-foreground">{pct(goal.progress)}</span>
      </button>
    );
  }
  const small = depth >= 3;
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex items-center gap-2 rounded-full text-left transition-shadow",
        small ? "max-w-[150px] px-3 py-1.5" : "max-w-[170px] px-3.5 py-2",
        "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/30",
        // Erledigt: zuruecktreten (grau, gestrichelt, flach). Offen: kraeftiger Rand + Schatten.
        goal.done
          ? "border border-dashed border-border bg-secondary/60 opacity-45 shadow-none"
          : "border-2 bg-card shadow-md",
        isNext && !goal.done && "ring-2 ring-primary ring-offset-2 ring-offset-background",
        selected && "shadow-lg",
      )}
      style={{ borderColor: goal.done ? undefined : color }}
    >
      {goal.done ? (
        <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
          <Check className="h-3 w-3" />
        </span>
      ) : (
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
      )}
      <span className="min-w-0">
        <span className={cn(
          "line-clamp-2 leading-tight",
          small ? "text-xs" : "text-sm",
          goal.done ? "line-through text-muted-foreground" : small ? "font-medium" : "font-semibold",
        )}>
          {goal.title}
        </span>
        {!goal.done && goal.leafCount > 1 && (
          <span className="block font-data text-[11px] text-muted-foreground">{pct(goal.progress)} · {goal.leafDone}/{goal.leafCount}</span>
        )}
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Detail-Panel                                                        */
/* ------------------------------------------------------------------ */

function InlineAdd({ placeholder, onAdd, pending }: { placeholder: string; onAdd: (t: string) => void; pending?: boolean }) {
  const [v, setV] = React.useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV(""); } }}
    >
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={placeholder}
        className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <Button type="submit" size="sm" variant="secondary" disabled={!v.trim() || pending}>
        <Plus className="h-4 w-4" />
      </Button>
    </form>
  );
}

/** Offene oben, erledigte darunter in eigenem, eingeklapptem Block "Erledigt (n)". */
function SplitDone<T extends { done: boolean }>({ items, render }: { items: T[]; render: (it: T) => React.ReactNode }) {
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  if (items.length === 0) return null;
  return (
    <div className="space-y-2">
      {open.length > 0 && <ul className="space-y-1.5">{open.map(render)}</ul>}
      {done.length > 0 && (
        <details className="group rounded-md bg-secondary/50 px-1 py-1">
          <summary className="cursor-pointer list-none px-1 text-[11px] font-medium text-muted-foreground select-none">
            <span className="inline-block transition-transform group-open:rotate-90">›</span> Erledigt ({done.length})
          </summary>
          <ul className="mt-1.5 space-y-1.5 opacity-70">{done.map(render)}</ul>
        </details>
      )}
    </div>
  );
}

function DetailPanel({
  goal, byId, onClose, onSelect,
}: { goal: GoalNode; byId: Map<string, GoalNode>; onClose: () => void; onSelect: (id: string) => void }) {
  const { update, create, makeTodo, toggleTodo } = useGoalActions();
  const trail = pathTo(byId, goal.id);
  const root = trail[0] ?? goal;
  const color = goalColor(root);
  const due = dueLabel(goal.targetDate);
  const kids = goal.childIds.map((id) => byId.get(id)).filter((g): g is GoalNode => Boolean(g));
  const next = goal.nextStepId && goal.nextStepId !== goal.id ? byId.get(goal.nextStepId) : undefined;

  return (
    <aside
      data-nopan
      className={cn(
        "absolute z-20 flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl",
        "inset-x-2 bottom-2 max-h-[62%] sm:inset-x-auto sm:bottom-3 sm:right-3 sm:top-3 sm:max-h-none sm:w-[340px]",
      )}
      aria-label={`Details zu ${goal.title}`}
    >
      <div className="flex items-start gap-3 border-b border-border p-4">
        <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: color }} />
        <div className="min-w-0 flex-1">
          {trail.length > 1 && (
            <p className="mb-0.5 truncate text-xs text-muted-foreground">
              {trail.slice(0, -1).map((t) => t.title).join(" › ")}
            </p>
          )}
          <h2 className="text-base font-semibold leading-snug">{goal.title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            <span className="font-data">{pct(goal.progress)}</span>
            {goal.leafCount > 1 && ` · ${goal.leafDone} von ${goal.leafCount} Schritten`}
            {due && <span className={cn(due.overdue && "text-red-600")}> · {due.text}</span>}
          </p>
        </div>
        <button type="button" onClick={onClose} className="rounded-md p-1 text-muted-foreground hover:bg-secondary" aria-label="Schließen">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {goal.description && <p className="text-sm text-muted-foreground">{goal.description}</p>}

        {(() => {
          const t = timeElapsed(goal, trail.length === 1);
          if (t === null) return null;
          const ahead = goal.progress - t;
          return (
            <div className="space-y-1.5">
              <div className="relative h-2 overflow-hidden rounded-full bg-secondary">
                <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${goal.progress * 100}%`, background: color }} />
                <div className="absolute inset-y-[-2px] w-0.5 bg-foreground/70" style={{ left: `${t * 100}%` }} aria-hidden />
              </div>
              <p className="text-xs text-muted-foreground">
                Erledigt <span className="font-data">{pct(goal.progress)}</span> · Zeit vorbei <span className="font-data">{pct(t)}</span>
                {t > 0.02 && (
                  <span className={cn(ahead >= -0.05 ? "text-primary" : "text-amber-700")}>
                    {" "}· {ahead >= -0.05 ? "im Plan" : "etwas hinterher"}
                  </span>
                )}
              </p>
            </div>
          );
        })()}

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={goal.done ? "secondary" : "default"} onClick={() => update.mutate({ id: goal.id, done: !goal.done })}>
            <Check className="mr-1.5 h-4 w-4" /> {goal.done ? "Wieder öffnen" : "Erledigt"}
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <Link href={`/goals/${goal.id}`}>Bearbeiten <ArrowUpRight className="ml-1 h-3.5 w-3.5" /></Link>
          </Button>
          {(goal.mapDx || goal.mapDy) ? (
            <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: goal.id, mapDx: null, mapDy: null })}>
              Position zurücksetzen
            </Button>
          ) : null}
        </div>

        {next && (
          <button
            type="button"
            onClick={() => onSelect(next.id)}
            className="block w-full rounded-lg bg-accent px-3 py-2.5 text-left"
          >
            <span className="block text-[11px] font-medium text-accent-foreground">Nächster Schritt</span>
            <span className="text-sm font-medium">{next.title}</span>
          </button>
        )}

        <section className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">Unterziele</h3>
          <SplitDone
            items={kids}
            render={(k) => (
              <li key={k.id}>
                <button type="button" onClick={() => onSelect(k.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", k.done ? "bg-primary" : "")} style={k.done ? undefined : { background: color }} />
                  <span className={cn("flex-1 truncate", k.done ? "text-muted-foreground line-through" : "font-medium")}>{k.title}</span>
                  <span className="font-data text-[11px] text-muted-foreground">{pct(k.progress)}</span>
                </button>
              </li>
            )}
          />
          <InlineAdd
            placeholder="Unterziel hinzufügen"
            pending={create.isPending}
            onAdd={(title) => create.mutate({ title, parentId: goal.id })}
          />
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">ToDos</h3>
          <SplitDone
            items={goal.todos}
            render={(t) => (
              <li key={t.id} className="flex items-start gap-2.5 px-1">
                <TodoCheckbox
                  className="mt-0.5"
                  checked={t.done}
                  onCheck={(done) => toggleTodo.mutate({ todoId: t.id, done })}
                  aria-label={`${t.title} erledigen`}
                />
                <span className={cn("text-sm leading-snug", t.done ? "text-muted-foreground line-through" : "font-medium")}>{t.title}</span>
              </li>
            )}
          />
          <InlineAdd
            placeholder="ToDo für heute"
            pending={makeTodo.isPending}
            onAdd={(title) => makeTodo.mutate({ id: goal.id, title })}
          />
        </section>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Karte                                                               */
/* ------------------------------------------------------------------ */

export function GoalMap({
  roots, byId, focusId, showDoneTodos = false,
}: { roots: GoalNode[]; byId: Map<string, GoalNode>; focusId?: string | null; showDoneTodos?: boolean }) {
  const boxRef = React.useRef<HTMLDivElement>(null);
  const { view, setView, zoomAt, viewRef, lock } = usePanZoom(boxRef);
  const [selected, setSelected] = React.useState<string | null>(focusId ?? null);
  const { toggleTodo, update } = useGoalActions();

  const drag = useNodeDrag({
    viewRef,
    lock,
    onDrop: (id, mapDx, mapDy) => update.mutate({ id, mapDx, mapDy }),
  });
  const offsetOf = useOffsets(byId, drag.live);

  const layout = React.useMemo(
    () => layoutMindmap(roots, byId, { showDoneTodos }),
    [roots, byId, showDoneTodos],
  );
  // Automatische Position + von Hand verschobene Versaetze (inkl. Vorfahren)
  const pos = React.useMemo(
    () => new Map(layout.nodes.map((n) => {
      const o = offsetOf(n.kind === "todo" ? n.goalId : n.id);
      return [n.key, { ...n, x: n.x + o.x, y: n.y + o.y }];
    })),
    [layout, offsetOf],
  );

  // Naechste Schritte aller Hauptziele hervorheben
  const nextIds = React.useMemo(() => new Set(roots.map((r) => r.nextStepId).filter(Boolean) as string[]), [roots]);

  const fit = React.useCallback(() => {
    const el = boxRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const b = layout.bounds;
    const pad = 140;
    const w = b.maxX - b.minX + pad * 2;
    const h = b.maxY - b.minY + pad * 2;
    const k = clampK(Math.min(width / w, height / h, 1.1));
    setView({ k, x: width / 2 - ((b.minX + b.maxX) / 2) * k, y: height / 2 - ((b.minY + b.maxY) / 2) * k });
  }, [layout, setView]);

  const centerOn = React.useCallback((key: string, k = 1) => {
    const el = boxRef.current;
    const n = pos.get(key);
    if (!el || !n) return;
    const { width, height } = el.getBoundingClientRect();
    const wide = width >= 640;
    // Panel rechts (Desktop) bzw. unten (Handy) nicht verdecken
    const cx = wide ? (width - 340) / 2 : width / 2;
    const cy = wide ? height / 2 : height * 0.3;
    setView({ k, x: cx - n.x * k, y: cy - n.y * k });
  }, [pos, setView]);

  // Erstes Bild: alles zeigen bzw. auf das gewuenschte Ziel zoomen
  const didInit = React.useRef(false);
  React.useEffect(() => {
    if (didInit.current || layout.nodes.length === 0) return;
    didInit.current = true;
    if (focusId && pos.has(`g:${focusId}`)) centerOn(`g:${focusId}`, 1);
    else fit();
  }, [layout, focusId, pos, fit, centerOn]);

  const select = (id: string) => { if (!drag.wasDrag()) setSelected(id); };
  const selectedGoal = selected ? byId.get(selected) : undefined;

  const zoomBy = (f: number) => {
    const el = boxRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    zoomAt(width / 2, height / 2, view.k * f);
  };

  return (
    <div
      ref={boxRef}
      className="relative h-full w-full touch-none select-none overflow-hidden rounded-xl border border-border bg-[radial-gradient(circle,hsl(var(--border))_1px,transparent_1px)] [background-size:24px_24px] cursor-grab active:cursor-grabbing"
      style={{ WebkitTouchCallout: "none" }}
      onClick={(e) => { if (e.target === e.currentTarget) setSelected(null); }}
      // Langes Druecken soll kein Kontextmenue (Android) oeffnen
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="absolute left-0 top-0 origin-top-left"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
      >
        <svg className="absolute overflow-visible" style={{ left: 0, top: 0 }} width="1" height="1" aria-hidden>
          {layout.edges.map((e) => {
            const a = pos.get(e.from);
            const b = pos.get(e.to);
            if (!a || !b) return null;
            const root = byId.get(b.rootId);
            const color = root ? goalColor(root) : "#999";
            const target = b.kind === "goal" ? byId.get(b.id) : undefined;
            return (
              <path
                key={`${e.from}-${e.to}`}
                d={edgePath(a, b)}
                fill="none"
                stroke={color}
                strokeOpacity={target?.done ? 0.25 : e.kind === "todo" ? 0.45 : 0.6}
                strokeWidth={e.kind === "todo" ? 1.25 : Math.max(1.5, 4.5 - e.depth)}
                strokeDasharray={e.kind === "todo" ? "4 4" : undefined}
                strokeLinecap="round"
              />
            );
          })}
        </svg>

        {layout.nodes.map((n: MapNode) => {
          const root = byId.get(n.rootId);
          if (!root) return null;
          if (n.kind === "todo") {
            const goal = byId.get(n.goalId);
            const todo = goal?.todos.find((t) => t.id === n.id);
            if (!todo) return null;
            const p = pos.get(n.key) ?? n;
            return (
              <div
                key={n.key}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: p.x, top: p.y }}
              >
                <div className={cn(
                  "flex max-w-[150px] items-center gap-2 rounded-md px-2 py-1",
                  todo.done
                    ? "border border-dashed border-border bg-secondary/60 opacity-40"
                    : "border border-border bg-background shadow-sm",
                )}>
                  <TodoCheckbox
                    checked={todo.done}
                    onCheck={(done) => toggleTodo.mutate({ todoId: todo.id, done })}
                    aria-label={`${todo.title} erledigen`}
                  />
                  <span className={cn("line-clamp-2 text-xs leading-tight", todo.done && "line-through")}>{todo.title}</span>
                </div>
              </div>
            );
          }
          const goal = byId.get(n.id);
          if (!goal) return null;
          const p = pos.get(n.key) ?? n;
          const lifted = drag.live?.id === goal.id;
          return (
            <div
              key={n.key}
              className={cn(
                "absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-150",
                drag.holding === goal.id && "scale-95",
                lifted && "z-30 scale-110 drop-shadow-xl",
              )}
              style={{ left: p.x, top: p.y }}
              onPointerDown={(e) => drag.onPointerDown(e, goal)}
              title="Gedrückt halten zum Verschieben"
            >
              <GoalBubble
                goal={goal}
                root={root}
                depth={n.depth}
                isNext={nextIds.has(goal.id)}
                selected={selected === goal.id}
                onSelect={() => select(goal.id)}
              />
            </div>
          );
        })}
      </div>

      <div data-nopan className="absolute left-3 top-3 z-10 flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm">
        <button type="button" className="grid h-9 w-9 place-items-center hover:bg-secondary" onClick={() => zoomBy(1.25)} aria-label="Hineinzoomen"><Plus className="h-4 w-4" /></button>
        <button type="button" className="grid h-9 w-9 place-items-center border-t border-border hover:bg-secondary" onClick={() => zoomBy(0.8)} aria-label="Herauszoomen"><Minus className="h-4 w-4" /></button>
        <button type="button" className="grid h-9 w-9 place-items-center border-t border-border hover:bg-secondary" onClick={fit} aria-label="Alles zeigen"><Maximize2 className="h-4 w-4" /></button>
      </div>

      {selectedGoal && (
        <DetailPanel
          key={selectedGoal.id}
          goal={selectedGoal}
          byId={byId}
          onClose={() => setSelected(null)}
          onSelect={(id) => { setSelected(id); centerOn(`g:${id}`, Math.max(view.k, 0.9)); }}
        />
      )}
    </div>
  );
}
