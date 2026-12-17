/**
 * Radiales Mindmap-Layout fuer die Zielkarte.
 *
 * Hauptziele liegen in der Mitte (eines: genau im Zentrum, mehrere: auf einem
 * kleinen Ring). Jedes Unterziel bekommt einen Winkelbereich proportional zu
 * der Anzahl seiner Blaetter (Unterziele + ToDos) und liegt eine Ringstufe
 * weiter aussen. ToDos haengen als kleinste Blaetter an ihrer Etappe.
 * Rein funktional (keine DOM-Abhaengigkeit), damit testbar.
 */
import type { GoalNode } from "./progress";

export interface MapNode {
  key: string;            // "g:<goalId>" oder "t:<todoId>"
  kind: "goal" | "todo";
  id: string;
  goalId: string;         // bei ToDos: die Etappe, an der es haengt
  rootId: string;
  parentKey: string | null;
  depth: number;          // 0 = Hauptziel
  x: number;
  y: number;
}
export interface MapEdge { from: string; to: string; kind: "goal" | "todo"; depth: number }
export interface MapLayout {
  nodes: MapNode[];
  edges: MapEdge[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const FIRST_GAP = 240;     // Hauptziel -> erste Ebene
const BRANCH_GAP = 200;    // jede weitere Ebene (vom Elternknoten aus)
const GOAL_SPACING = 150;   // Mindestabstand zweier Geschwister auf ihrem Bogen
const TODO_SPACING = 120;
const ROOT_RING = 210;     // Radius, auf dem mehrere Hauptziele liegen
const DEG = Math.PI / 180;

interface Opts { showTodos?: boolean; showDoneTodos?: boolean; maxTodos?: number }

/**
 * "Ast"-Layout: jeder Knoten faechert seine Kinder in Blickrichtung (weg vom
 * Elternknoten) auf. Der Abstand waechst, wenn viele Geschwister Platz brauchen.
 */
export function layoutMindmap(
  roots: GoalNode[],
  byId: Map<string, GoalNode>,
  opts: Opts = {},
): MapLayout {
  const { showTodos = true, showDoneTodos = false, maxTodos = 6 } = opts;

  const todosOf = (g: GoalNode) =>
    showTodos ? g.todos.filter((t) => showDoneTodos || !t.done).slice(0, maxTodos) : [];
  const childrenOf = (g: GoalNode) =>
    g.childIds.map((id) => byId.get(id)).filter((c): c is GoalNode => Boolean(c))
      .sort((a, b) => a.sortOrder - b.sortOrder);

  const weight = new Map<string, number>();
  const w = (g: GoalNode, seen: Set<string>): number => {
    if (seen.has(g.id)) return 1;
    seen.add(g.id);
    const sum = childrenOf(g).reduce((s, c) => s + w(c, seen), 0) + todosOf(g).length;
    const v = Math.max(1, sum);
    weight.set(g.id, v);
    return v;
  };
  roots.forEach((r) => w(r, new Set()));

  const nodes: MapNode[] = [];
  const edges: MapEdge[] = [];

  const place = (
    g: GoalNode, x: number, y: number, dir: number, fan: number, depth: number,
    rootId: string, parentKey: string | null, seen: Set<string>,
  ) => {
    if (seen.has(g.id)) return;
    seen.add(g.id);
    const key = `g:${g.id}`;
    nodes.push({ key, kind: "goal", id: g.id, goalId: g.id, rootId, parentKey, depth, x, y });
    if (parentKey) edges.push({ from: parentKey, to: key, kind: "goal", depth });

    const kids = childrenOf(g);
    const todos = todosOf(g);
    type Item = { kind: "goal"; g: GoalNode; share: number } | { kind: "todo"; id: string; share: number };
    // groessere Teilbaeume bekommen mehr Winkel (gedaempft, damit kleine Aeste nicht verschwinden)
    const items: Item[] = [
      ...kids.map((c) => ({ kind: "goal" as const, g: c, share: Math.sqrt(weight.get(c.id) ?? 1) })),
      ...todos.map((t) => ({ kind: "todo" as const, id: t.id, share: 0.8 })),
    ];
    if (items.length === 0) return;
    const total = items.reduce((s, i) => s + i.share, 0);

    const spacing = kids.length ? GOAL_SPACING : TODO_SPACING;
    const base = depth === 0 ? FIRST_GAP : BRANCH_GAP;
    // Bogenlaenge fan*D muss fuer alle Geschwister reichen
    const dist = Math.max(base, (items.length * spacing) / Math.max(fan, 0.6));
    // ein einzelnes Kind liegt gerade voraus
    let cursor = items.length === 1 ? dir : dir - fan / 2;
    const usable = items.length === 1 ? 0 : fan;

    for (const it of items) {
      const span = (it.share / total) * usable;
      const a = items.length === 1 ? dir : cursor + span / 2;
      if (it.kind === "goal") {
        // einzelnes Kind erbt den Faecher, sonst etwas breiter als der eigene Anteil
        const childFan = items.length === 1
          ? Math.max(120 * DEG, Math.min(fan, 170 * DEG))
          : Math.min(160 * DEG, Math.max(100 * DEG, span * 1.6));
        place(it.g, x + dist * Math.cos(a), y + dist * Math.sin(a), a, childFan, depth + 1, rootId, key, seen);
      } else {
        const d = dist * (kids.length ? 0.72 : 0.8);
        const tkey = `t:${it.id}`;
        nodes.push({
          key: tkey, kind: "todo", id: it.id, goalId: g.id, rootId, parentKey: key, depth: depth + 1,
          x: x + d * Math.cos(a), y: y + d * Math.sin(a),
        });
        edges.push({ from: key, to: tkey, kind: "todo", depth: depth + 1 });
      }
      cursor += span;
    }
  };

  if (roots.length === 1) {
    place(roots[0], 0, 0, -Math.PI / 2, 2 * Math.PI * (1 - 1 / Math.max(2, childrenOf(roots[0]).length + todosOf(roots[0]).length)), 0, roots[0].id, null, new Set());
  } else {
    const n = roots.length;
    const ring = Math.max(ROOT_RING, (n * 190) / (2 * Math.PI));
    roots.forEach((r, i) => {
      const a = -Math.PI / 2 + (i / n) * 2 * Math.PI;
      const fan = Math.min(200 * DEG, (2 * Math.PI) / n * 0.95);
      place(r, ring * Math.cos(a), ring * Math.sin(a), a, fan, 0, r.id, null, new Set());
    });
  }

  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const bounds = nodes.length
    ? { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
    : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { nodes, edges, bounds };
}
