"use client";

/**
 * "Meine Trainings einplanen" — User listet frei die Einheiten der Woche,
 * die KI verteilt sie sportwissenschaftlich (48h-Muskelgruppen-Regel, harte
 * Einheiten separieren, Kalender respektieren) und traegt sie direkt in den
 * Google-Kalender ein (via /api/coach/week-plan/schedule).
 */
import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CalendarCheck, Loader2, Wand2 } from "lucide-react";

interface ScheduleResponse {
  ok?: boolean;
  error?: string;
  applied?: boolean;
  applyError?: string;
  applyResult?: { created?: number; warnings?: string[] } | null;
  plan?: { openQuestions?: string[] } | null;
}

const PLACEHOLDER = `z.B.
2× Push, 1× Pull, 1× Beine
1 langer Lauf 18 km
1× VO2max-Intervalle Laufen (5×4min)
2× Zone-2-Rad 90 min`;

export function ScheduleTrainingsCard({ weekStartKey }: { weekStartKey: string }) {
  const qc = useQueryClient();
  const [text, setText] = React.useState("");
  const [directApply, setDirectApply] = React.useState(true);
  const [result, setResult] = React.useState<string | null>(null);

  const schedule = useMutation<ScheduleResponse, Error, void>({
    mutationFn: async () => {
      const res = await fetch("/api/coach/week-plan/schedule", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ trainings: text, weekStart: weekStartKey, apply: directApply }),
      });
      const json = (await res.json()) as ScheduleResponse;
      if (!res.ok) throw new Error(json.error ?? "Einplanung fehlgeschlagen");
      return json;
    },
    onSuccess: (r) => {
      const parts: string[] = [];
      if (r.applied && r.applyResult?.created !== undefined) {
        parts.push(`✓ Im Wochenplaner eingetragen — ${r.applyResult.created} Termine auch im Google-Kalender.`);
      } else if (r.applyError) {
        parts.push(`✓ Im Wochenplaner unten eingetragen. Google-Kalender: ${r.applyError}`);
      } else {
        parts.push("✓ Im Wochenplaner unten eingetragen — dort prüfen, verschieben oder löschen.");
      }
      const q = r.plan?.openQuestions ?? [];
      if (q.length) parts.push(`Rückfragen: ${q.join(" · ")}`);
      if (r.applyResult?.warnings?.length) parts.push(r.applyResult.warnings.join(" · "));
      setResult(parts.join(" "));
      setText("");
      void qc.invalidateQueries({ queryKey: ["week-plan-draft"] });
      void qc.invalidateQueries({ queryKey: ["calendar-range"] });
    },
    onError: (e) => setResult(e.message),
  });

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Wand2 className="h-4 w-4 text-primary" /> Meine Trainings einplanen
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Schreib einfach rein, was diese Woche ansteht — der Coach verteilt es nach
          Trainingslehre-Basics (≥ 48 h pro Muskelgruppe, harte Einheiten nie gehäuft,
          Long Run ans Wochenende, keine Kalender-Konflikte) und <strong>ergänzt automatisch
          die Einheiten, die dir zu deinen Wochenzielen noch fehlen</strong>. Das Ergebnis
          erscheint direkt im Wochenplaner unten.
        </p>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={PLACEHOLDER}
          rows={4}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => schedule.mutate()} disabled={text.trim().length < 5 || schedule.isPending}>
            {schedule.isPending ? (
              <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Plane…</>
            ) : (
              <><CalendarCheck className="h-4 w-4 mr-1.5" /> Einplanen{directApply ? " + in Kalender" : ""}</>
            )}
          </Button>
          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={directApply}
              onChange={(e) => setDirectApply(e.target.checked)}
              className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
            />
            Direkt in Kalender eintragen
          </label>
        </div>
        {result && <p className="text-xs text-muted-foreground">{result}</p>}
      </CardContent>
    </Card>
  );
}
