"use client";

/**
 * "Woche planen": Der Coach legt fest, an welchem TAG welche Einheit ansteht
 * (ohne Uhrzeit — die Zeit waehlst du selbst). Beruecksichtigt FH-Tage inkl.
 * Heimweg, Pruefungen, die Phase bis zum Hauptwettkampf, Garmin-Erholung und
 * die letzten 14 Tage. Optional kannst du Einheiten vorgeben.
 * Ergebnis: Wochenplaner unten + (optional) ganztaegige Eintraege im Google-Kalender.
 */
import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  plan?: { openQuestions?: string[]; weekFocus?: string } | null;
}

const PLACEHOLDER = `Optional, z. B.
diese Woche unbedingt: 1 langer Lauf, 2× Gym
Sa keine Zeit`;

export function ScheduleTrainingsCard({ weekStartKey }: { weekStartKey: string }) {
  const qc = useQueryClient();
  const [text, setText] = React.useState("");
  const [directApply, setDirectApply] = React.useState(true);
  const [result, setResult] = React.useState<string | null>(null);

  // Heimweg FH -> zuhause: nur was du eintraegst, nie geschaetzt
  const profileQ = useQuery<{ profile: { commuteMinutes?: number | null } | null }>({
    queryKey: ["training-profile-full"],
    queryFn: async () => {
      const r = await fetch("/api/training-profile");
      if (!r.ok) throw new Error("profile");
      return r.json();
    },
  });
  const [commute, setCommute] = React.useState<string>("");
  React.useEffect(() => {
    const v = profileQ.data?.profile?.commuteMinutes;
    if (v != null) setCommute(String(v));
  }, [profileQ.data]);

  const schedule = useMutation<ScheduleResponse, Error, void>({
    mutationFn: async () => {
      const c = commute.trim() === "" ? null : Number(commute);
      const res = await fetch("/api/coach/week-plan/schedule", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          trainings: text,
          weekStart: weekStartKey,
          apply: directApply,
          ...(c === null || (Number.isInteger(c) && c >= 0 && c <= 300) ? { commuteMinutes: c } : {}),
        }),
      });
      const json = (await res.json()) as ScheduleResponse;
      if (!res.ok) throw new Error(json.error ?? "Planung fehlgeschlagen");
      return json;
    },
    onSuccess: (r) => {
      const parts: string[] = [];
      if (r.plan?.weekFocus) parts.push(r.plan.weekFocus);
      if (r.applied && r.applyResult?.created !== undefined) {
        parts.push(`✓ ${r.applyResult.created} Einheiten als Tages-Einträge im Google-Kalender.`);
      } else if (r.applyError) {
        parts.push(`✓ Im Wochenplaner unten. Google-Kalender: ${r.applyError}`);
      } else {
        parts.push("✓ Im Wochenplaner unten eingetragen.");
      }
      const q = r.plan?.openQuestions ?? [];
      if (q.length) parts.push(`Rückfragen: ${q.join(" · ")}`);
      if (r.applyResult?.warnings?.length) parts.push(r.applyResult.warnings.join(" · "));
      setResult(parts.join(" "));
      setText("");
      void qc.invalidateQueries({ queryKey: ["week-plan-draft"] });
      void qc.invalidateQueries({ queryKey: ["calendar-range"] });
      void qc.invalidateQueries({ queryKey: ["training-profile-full"] });
    },
    onError: (e) => setResult(e.message),
  });

  const commuteInvalid = commute.trim() !== "" && !(Number.isInteger(Number(commute)) && Number(commute) >= 0 && Number(commute) <= 300);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Wand2 className="h-4 w-4 text-primary" /> Woche planen
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Der Coach legt fest, <strong>an welchem Tag was</strong> ansteht — ohne Uhrzeit, die wählst du selbst.
          Er richtet sich nach deinen FH-Tagen (inkl. Heimweg), Prüfungen, der Trainingsphase bis zu deinem
          nächsten Rennen, deinen Zielen und deiner Erholung laut Garmin. Einheiten vorgeben ist optional.
        </p>
        <label className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Heimweg FH → zuhause</span>
          <input
            inputMode="numeric"
            value={commute}
            onChange={(e) => setCommute(e.target.value.replace(/[^\d]/g, ""))}
            placeholder="z. B. 60"
            className="h-8 w-20 rounded-md border border-input bg-background px-2 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <span className="text-muted-foreground">Minuten</span>
          {commute.trim() === "" && <span className="text-amber-700">— noch nicht angegeben, der Coach plant FH-Tage dann vorsichtig</span>}
        </label>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={PLACEHOLDER}
          rows={3}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => schedule.mutate()} disabled={schedule.isPending || commuteInvalid}>
            {schedule.isPending ? (
              <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Plane…</>
            ) : (
              <><CalendarCheck className="h-4 w-4 mr-1.5" /> Woche planen{directApply ? " + in Kalender" : ""}</>
            )}
          </Button>
          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={directApply}
              onChange={(e) => setDirectApply(e.target.checked)}
              className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
            />
            Als Tages-Einträge in den Kalender
          </label>
        </div>
        {result && <p className="text-xs text-muted-foreground">{result}</p>}
      </CardContent>
    </Card>
  );
}
