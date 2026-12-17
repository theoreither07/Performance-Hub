/**
 * Ziele / Visionboard — Fortschritt und "naechster Schritt".
 *
 * Ein Ziel ist ein Baum aus immer kleineren Etappen. Gespeichert wird nur,
 * ob eine Etappe erledigt ist (doneAt); der Fortschritt wird hier berechnet:
 *   - Blatt ohne Verknuepfung: erledigt = 100 %, sonst 0 %
 *   - verknuepfte ToDos: Anteil erledigter ToDos (zaehlt wie eine Unter-Etappe)
 *   - Sportziel (LongTermGoal): Weg vom Start- zum Zielwert (zaehlt wie eine Unter-Etappe)
 *   - Knoten: gewichteter Schnitt seiner Bestandteile
 * Der naechste Schritt ist die erste offene Etappe ganz unten im Baum
 * (Reihenfolge = sortOrder), also das Kleinste, was du jetzt tun kannst.
 */

export interface GoalRow {
  id: string;
  parentId: string | null;
  area: "PRIVATE" | "FH" | "BUSINESS";
  title: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  targetDate: Date | null;
  doneAt: Date | null;
  weight: number;
  sortOrder: number;
  longTermGoalId: string | null;
  mapDx?: number | null;
  mapDy?: number | null;
}

export interface GoalTodo {
  id: string;
  title: string;
  done: boolean;
  dueDate: string | null;
}

export interface SportProgress {
  /** 0..1 oder null, wenn keine Messwerte vorhanden sind */
  progress: number | null;
  name: string;
  current: number | null;
  target: number | null;
  start: number | null;
  unit: string | null;
}

export interface GoalNode {
  id: string;
  parentId: string | null;
  area: GoalRow["area"];
  title: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  targetDate: string | null;
  done: boolean;
  doneAt: string | null;
  weight: number;
  sortOrder: number;
  longTermGoalId: string | null;
  /** 0..1 */
  progress: number;
  /** Etappen ohne Unter-Etappen in diesem Teilbaum (inkl. sich selbst, wenn Blatt) */
  leafCount: number;
  leafDone: number;
  childIds: string[];
  todos: GoalTodo[];
  sport: SportProgress | null;
  /** id der kleinsten offenen Etappe in diesem Teilbaum, null wenn alles erledigt */
  nextStepId: string | null;
  depth: number;
  /** Von Hand verschobene Kartenposition relativ zur automatischen (0 = nicht verschoben) */
  mapDx?: number;
  mapDy?: number;
}

export function computeGoalTree(
  rows: GoalRow[],
  todosByGoal: Map<string, GoalTodo[]>,
  sportById: Map<string, SportProgress>,
): Map<string, GoalNode> {
  const children = new Map<string | null, GoalRow[]>();
  for (const r of rows) {
    const key = r.parentId ?? null;
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(r);
  }
  for (const list of children.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
  }

  const nodes = new Map<string, GoalNode>();

  const visit = (row: GoalRow, depth: number, seen: Set<string>): GoalNode => {
    // Schutz gegen Zyklen (sollte die API nie zulassen)
    if (seen.has(row.id)) throw new Error(`Zyklus im Zielbaum bei ${row.id}`);
    seen.add(row.id);

    const kids = (children.get(row.id) ?? []).map((k) => visit(k, depth + 1, seen));
    const todos = todosByGoal.get(row.id) ?? [];
    const sport = row.longTermGoalId ? sportById.get(row.longTermGoalId) ?? null : null;

    const parts: { value: number; weight: number }[] = kids.map((k) => ({
      value: k.progress,
      weight: Math.max(1, k.weight),
    }));
    if (todos.length > 0) {
      parts.push({ value: todos.filter((t) => t.done).length / todos.length, weight: 1 });
    }
    if (sport?.progress != null) parts.push({ value: sport.progress, weight: 1 });

    let progress: number;
    if (row.doneAt) progress = 1;
    else if (parts.length === 0) progress = 0;
    else {
      const total = parts.reduce((s, p) => s + p.weight, 0);
      progress = parts.reduce((s, p) => s + p.value * p.weight, 0) / total;
    }

    const isLeaf = kids.length === 0;
    // Erledigt: abgehakt ODER alles darunter fertig (Etappen, verknuepfte ToDos, Sportwert erreicht)
    const done = Boolean(row.doneAt) || (parts.length > 0 && progress >= 0.9999);

    let nextStepId: string | null = null;
    if (!done) {
      const firstOpen = kids.find((k) => !k.done);
      nextStepId = firstOpen ? firstOpen.nextStepId ?? firstOpen.id : row.id;
    }

    const node: GoalNode = {
      id: row.id,
      parentId: row.parentId,
      area: row.area,
      title: row.title,
      description: row.description,
      icon: row.icon,
      color: row.color,
      targetDate: row.targetDate ? row.targetDate.toISOString().slice(0, 10) : null,
      done,
      doneAt: row.doneAt ? row.doneAt.toISOString() : null,
      weight: row.weight,
      sortOrder: row.sortOrder,
      longTermGoalId: row.longTermGoalId,
      progress: Math.min(1, Math.max(0, progress)),
      leafCount: isLeaf ? 1 : kids.reduce((s, k) => s + k.leafCount, 0),
      leafDone: isLeaf ? (done ? 1 : 0) : kids.reduce((s, k) => s + k.leafDone, 0),
      childIds: kids.map((k) => k.id),
      todos,
      sport,
      nextStepId,
      depth,
      mapDx: row.mapDx ?? 0,
      mapDy: row.mapDy ?? 0,
    };
    nodes.set(row.id, node);
    return node;
  };

  for (const root of children.get(null) ?? []) visit(root, 0, new Set());
  return nodes;
}

/** Fortschritt eines Sportziels vom Start- zum Zielwert (funktioniert fuer steigende und fallende Ziele). */
export function sportFraction(start: number | null, current: number | null, target: number | null): number | null {
  if (start == null || current == null || target == null) return null;
  if (start === target) return current === target ? 1 : 0;
  const f = (current - start) / (target - start);
  return Math.min(1, Math.max(0, f));
}
