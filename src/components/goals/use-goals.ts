"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GoalNode } from "@/lib/goals/progress";
import type { LongTermGoalOption } from "@/lib/goals/load";
import { useToast } from "@/components/ui/toast";
import { syncNow } from "@/lib/sync/sync-engine";

export type { GoalNode };

interface GoalsResponse {
  goals: GoalNode[];
  longTermGoals: LongTermGoalOption[];
}

export function useGoals() {
  const query = useQuery<GoalsResponse>({
    queryKey: ["goals"],
    queryFn: async () => {
      const res = await fetch("/api/goals");
      if (!res.ok) throw new Error("Ziele konnten nicht geladen werden");
      return res.json();
    },
    // Immer frisch: ToDos koennen auch in der ToDo-Liste abgehakt worden sein
    staleTime: 0,
    refetchOnMount: "always",
  });

  const byId = React.useMemo(() => {
    const m = new Map<string, GoalNode>();
    for (const g of query.data?.goals ?? []) m.set(g.id, g);
    return m;
  }, [query.data]);

  const roots = React.useMemo(
    () =>
      (query.data?.goals ?? [])
        .filter((g) => g.parentId === null)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [query.data],
  );

  return { ...query, byId, roots, longTermGoals: query.data?.longTermGoals ?? [] };
}

/** Kette von der Wurzel bis zur Etappe (inklusive). */
export function pathTo(byId: Map<string, GoalNode>, id: string): GoalNode[] {
  const out: GoalNode[] = [];
  let cur = byId.get(id);
  const guard = new Set<string>();
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id);
    out.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.error === "string" ? data.error : `HTTP ${res.status}`);
  }
  return res.json();
}

export interface GoalInput {
  title?: string;
  parentId?: string | null;
  area?: GoalNode["area"];
  description?: string | null;
  icon?: string | null;
  color?: string | null;
  targetDate?: string | null;
  longTermGoalId?: string | null;
  weight?: number;
  done?: boolean;
  moveBy?: -1 | 1;
  mapDx?: number | null;
  mapDy?: number | null;
}

const ERROR_TEXT: Record<string, string> = {
  not_found: "Diese Etappe gibt es nicht mehr. Die Seite wurde neu geladen.",
  parent_not_found: "Das übergeordnete Ziel wurde gelöscht. Die Seite wurde neu geladen.",
  sport_goal_not_found: "Das verknüpfte Sportziel gibt es nicht mehr.",
  invalid: "Eingabe unvollständig. Prüf Titel und Datum.",
};

/** Alle Schreib-Aktionen; jede laedt danach Ziele (und ToDos) neu und meldet Fehler als Toast. */
export function useGoalActions() {
  const qc = useQueryClient();
  const toast = useToast();

  const after = {
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["goals"] });
      // ToDo-Liste (Dexie, offline-first) holt sich Aenderungen an verknuepften ToDos
      void syncNow().catch(() => {});
    },
    onError: (e: Error) => toast.error("Nicht gespeichert", ERROR_TEXT[e.message] ?? e.message),
  };

  const create = useMutation({
    mutationFn: (input: GoalInput & { title: string }) => call("/api/goals", "POST", input) as Promise<{ id: string }>,
    ...after,
  });
  const update = useMutation({
    mutationFn: ({ id, ...input }: GoalInput & { id: string }) => call(`/api/goals/${id}`, "PATCH", input),
    // Abhaken fuehlt sich sofort an: Status lokal setzen, Fortschritt kommt mit dem Refetch
    // Kartenposition ebenso, sonst springt der Knoten nach dem Loslassen kurz zurueck.
    onMutate: async ({ id, done, mapDx, mapDy }) => {
      const patch: Partial<GoalNode> = {};
      if (done !== undefined) patch.done = done;
      if (mapDx !== undefined) patch.mapDx = mapDx ?? 0;
      if (mapDy !== undefined) patch.mapDy = mapDy ?? 0;
      if (Object.keys(patch).length === 0) return;
      await qc.cancelQueries({ queryKey: ["goals"] });
      qc.setQueryData<GoalsResponse>(["goals"], (old) =>
        old ? { ...old, goals: old.goals.map((g) => (g.id === id ? { ...g, ...patch } : g)) } : old,
      );
    },
    ...after,
  });
  const remove = useMutation({
    mutationFn: (id: string) => call(`/api/goals/${id}`, "DELETE"),
    ...after,
  });
  const makeTodo = useMutation({
    mutationFn: ({ id, title, dueDate }: { id: string; title?: string; dueDate?: string | null }) =>
      call(`/api/goals/${id}/todo`, "POST", { title, dueDate }),
    ...after,
  });
  const toggleTodo = useMutation({
    mutationFn: ({ todoId, done }: { todoId: string; done: boolean }) =>
      call(`/api/goals/todo/${todoId}`, "PATCH", { done }),
    ...after,
  });

  return { create, update, remove, makeTodo, toggleTodo };
}
