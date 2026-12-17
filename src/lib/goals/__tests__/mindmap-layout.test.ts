import { describe, expect, it } from "vitest";
import { layoutMindmap } from "../mindmap-layout";
import type { GoalNode } from "../progress";

function g(id: string, parentId: string | null, childIds: string[], todos = 0): GoalNode {
  return {
    id, parentId, area: "PRIVATE", title: id, description: null, icon: null, color: null,
    targetDate: null, done: false, doneAt: null, weight: 1, sortOrder: 0, longTermGoalId: null,
    progress: 0, leafCount: 1, leafDone: 0, childIds,
    todos: Array.from({ length: todos }, (_, i) => ({ id: `${id}-t${i}`, title: "t", done: false, dueDate: null })),
    sport: null, nextStepId: null, depth: 0,
  } as GoalNode;
}

describe("layoutMindmap", () => {
  it("setzt ein einzelnes Hauptziel in die Mitte und Kinder nach aussen", () => {
    const nodes = [g("r", null, ["a", "b"]), g("a", "r", [], 2), g("b", "r", ["c"]), g("c", "b", [])];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const l = layoutMindmap([nodes[0]], byId);
    const at = (k: string) => l.nodes.find((n) => n.key === k)!;
    expect(at("g:r").x).toBeCloseTo(0);
    expect(at("g:r").y).toBeCloseTo(0);
    const r = (k: string) => Math.hypot(at(k).x, at(k).y);
    expect(r("g:c")).toBeGreaterThan(r("g:b"));
    expect(l.nodes.filter((n) => n.kind === "todo")).toHaveLength(2);
    expect(l.edges).toHaveLength(5);
  });

  it("verteilt mehrere Hauptziele um die Mitte", () => {
    const nodes = [g("r1", null, []), g("r2", null, [])];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const l = layoutMindmap(nodes, byId);
    const [a, b] = l.nodes;
    expect(Math.hypot(a.x, a.y)).toBeGreaterThan(100);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(200);
  });
});
