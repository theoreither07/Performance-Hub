import { describe, it, expect } from "vitest";
import { computeGoalTree, sportFraction, type GoalRow, type GoalTodo } from "../progress";

function row(id: string, parentId: string | null, extra: Partial<GoalRow> = {}): GoalRow {
  return {
    id, parentId, area: "FH", title: id, description: null, icon: null, color: null,
    targetDate: null, doneAt: null, weight: 1, sortOrder: 0, longTermGoalId: null, ...extra,
  };
}

describe("computeGoalTree", () => {
  // FH abschliessen → Praktikum (Bewerbung → CV, Anschreiben) + Auslandssemester
  const rows = [
    row("fh", null),
    row("praktikum", "fh", { sortOrder: 1 }),
    row("ausland", "fh", { sortOrder: 2 }),
    row("cv", "praktikum", { sortOrder: 1, doneAt: new Date() }),
    row("anschreiben", "praktikum", { sortOrder: 2 }),
  ];

  it("rechnet Fortschritt als Schnitt der Etappen und findet den kleinsten offenen Schritt", () => {
    const t = computeGoalTree(rows, new Map(), new Map());
    expect(t.get("praktikum")!.progress).toBeCloseTo(0.5);
    expect(t.get("fh")!.progress).toBeCloseTo(0.25);
    expect(t.get("fh")!.nextStepId).toBe("anschreiben");
    expect(t.get("fh")!.leafCount).toBe(3);
    expect(t.get("fh")!.leafDone).toBe(1);
  });

  it("zaehlt verknuepfte ToDos und springt zum naechsten Ast, wenn einer fertig ist", () => {
    const todos = new Map<string, GoalTodo[]>([
      ["ausland", [{ id: "t1", title: "Lernen", done: true, dueDate: null }, { id: "t2", title: "x", done: false, dueDate: null }]],
    ]);
    const done = rows.map((r) => (r.id === "anschreiben" ? { ...r, doneAt: new Date() } : r));
    const t = computeGoalTree(done, todos, new Map());
    expect(t.get("praktikum")!.done).toBe(true);
    expect(t.get("ausland")!.progress).toBeCloseTo(0.5);
    expect(t.get("fh")!.nextStepId).toBe("ausland");
    expect(t.get("fh")!.progress).toBeCloseTo(0.75);
  });

  it("eine Etappe, deren ToDos alle erledigt sind, gilt als erledigt", () => {
    const todos = new Map<string, GoalTodo[]>([["anschreiben", [{ id: "t", title: "a", done: true, dueDate: null }]]]);
    const t = computeGoalTree(rows, todos, new Map());
    expect(t.get("anschreiben")!.done).toBe(true);
    expect(t.get("fh")!.nextStepId).toBe("ausland");
  });

  it("Gewichte verschieben den Fortschritt", () => {
    const w = rows.map((r) => (r.id === "ausland" ? { ...r, weight: 3 } : r));
    expect(computeGoalTree(w, new Map(), new Map()).get("fh")!.progress).toBeCloseTo(0.125);
  });

  it("ein als erreicht markiertes Ziel ist 100 % und hat keinen naechsten Schritt", () => {
    const d = rows.map((r) => (r.id === "fh" ? { ...r, doneAt: new Date() } : r));
    const fh = computeGoalTree(d, new Map(), new Map()).get("fh")!;
    expect(fh.progress).toBe(1);
    expect(fh.nextStepId).toBeNull();
  });
});

describe("sportFraction", () => {
  it("funktioniert fuer fallende und steigende Ziele", () => {
    expect(sportFraction(85, 80, 75)).toBeCloseTo(0.5);
    expect(sportFraction(50, 53, 56)).toBeCloseTo(0.5);
    expect(sportFraction(50, 60, 56)).toBe(1);
    expect(sportFraction(null, 1, 2)).toBeNull();
  });
});
