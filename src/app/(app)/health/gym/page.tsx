"use client";

/**
 * Gym-Seite: Alpha-Progression-Import + Kraft-Statistiken.
 * Import: CSV aus der App (Profil → Daten exportieren) einfuegen oder als Datei laden.
 * Stats: Wochen-Volumen, Saetze, e1RM-Progression pro Uebung (Epley).
 */
import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Dumbbell, Loader2, Mail, TrendingDown, TrendingUp, Upload } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils/cn";
import { Chart } from "react-chartjs-2";
import "@/components/charts/chartjs-setup";
import { PERF_COLORS, PERF_BASE_OPTIONS } from "@/components/charts/chartjs-setup";

interface SeriesPoint {
  date: string;
  e1rm: number | null;
  tenRm: number | null;
  topWeight: number | null;
  weightKg: number | null;
  reps: number | null;
}

interface ExerciseStat {
  exercise: string;
  lastDate: string;
  totalSets: number;
  bestWeight: number | null;
  currentE1rm: number | null;
  currentTenRm: number | null;
  deltaE1rm: number | null;
  series: SeriesPoint[];
}

interface GymSession {
  date: string;
  totalSets: number;
  exerciseCount: number;
  volume: number;
  exercises: { exercise: string; sets: number; topWeight: number | null; topReps: number | null; e1rm: number | null }[];
}

interface GymStats {
  totalSets: number;
  weeks: { weekStart: string; volume: number; sets: number; sessions: number }[];
  exercises: ExerciseStat[];
  sessions: GymSession[];
  current: { weekVolume: number; weekSets: number; weekSessions: number; lastImport: string | null };
}

interface ImportResult {
  imported: number;
  days: number;
  exercises: number;
  skipped: number;
  warnings: string[];
}

interface MailImportResult {
  messagesChecked: number;
  attachmentsChecked: number;
  imported: number;
  days: number;
  files: string[];
  warnings: string[];
}

const fmtDate = (key: string) => `${key.slice(8, 10)}.${key.slice(5, 7)}.`;
const fmtSessionDate = (key: string) =>
  new Date(key + "T12:00:00").toLocaleDateString("de-AT", { weekday: "short", day: "2-digit", month: "2-digit", year: "2-digit" });

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="font-data mt-1 text-xl font-semibold">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

function VolumeChart({ weeks }: { weeks: GymStats["weeks"] }) {
  const data = React.useMemo(
    () => ({
      labels: weeks.map((w) => fmtDate(w.weekStart)),
      datasets: [
        {
          label: "Volumen (kg)",
          data: weeks.map((w) => w.volume),
          backgroundColor: PERF_COLORS.ctl,
          borderRadius: 4,
          barPercentage: 0.75,
          categoryPercentage: 0.85,
        },
      ],
    }),
    [weeks],
  );
  const options = React.useMemo(
    () => ({
      ...PERF_BASE_OPTIONS,
      plugins: {
        ...PERF_BASE_OPTIONS.plugins,
        legend: { display: false },
        tooltip: {
          ...PERF_BASE_OPTIONS.plugins.tooltip,
          callbacks: {
            afterBody: (items: { dataIndex: number }[]) => {
              const w = weeks[items[0]?.dataIndex ?? 0];
              return w ? `${w.sets} Sätze · ${w.sessions} Trainings` : "";
            },
          },
        },
      },
    }),
    [weeks],
  );
  return (
    <div className="h-52" role="img" aria-label="Trainingsvolumen pro Woche">
      <Chart type="bar" data={data} options={options} />
    </div>
  );
}

function ProgressionChart({ ex }: { ex: ExerciseStat }) {
  const data = React.useMemo(
    () => ({
      labels: ex.series.map((p) => fmtDate(p.date)),
      datasets: [
        {
          label: "1RM (geschätzt)",
          data: ex.series.map((p) => p.e1rm),
          borderColor: PERF_COLORS.ctl,
          backgroundColor: "rgba(57,135,229,0.08)",
          fill: false,
          borderWidth: 2,
          pointRadius: 2,
          pointHoverRadius: 5,
          tension: 0.25,
          spanGaps: true,
        },
        {
          label: "10RM (geschätzt)",
          data: ex.series.map((p) => p.tenRm),
          borderColor: PERF_COLORS.atl ?? "#e0a03a",
          backgroundColor: "transparent",
          borderWidth: 2,
          pointRadius: 2,
          pointHoverRadius: 5,
          tension: 0.25,
          spanGaps: true,
        },
        {
          label: "Top-Gewicht",
          data: ex.series.map((p) => p.topWeight),
          borderColor: "#3ecf8e",
          backgroundColor: "transparent",
          borderWidth: 2,
          borderDash: [5, 4],
          pointRadius: 2,
          pointHoverRadius: 5,
          tension: 0.25,
          spanGaps: true,
        },
      ],
    }),
    [ex],
  );
  const options = React.useMemo(
    () => ({
      ...PERF_BASE_OPTIONS,
      plugins: {
        ...PERF_BASE_OPTIONS.plugins,
        legend: {
          display: true,
          position: "top" as const,
          labels: { boxWidth: 12, boxHeight: 12, usePointStyle: true, font: { size: 11 } },
        },
        tooltip: {
          ...PERF_BASE_OPTIONS.plugins.tooltip,
          callbacks: {
            afterBody: (items: { dataIndex: number }[]) => {
              const p = ex.series[items[0]?.dataIndex ?? 0];
              return p && p.weightKg ? `Bestes Set: ${p.weightKg} kg × ${p.reps}` : "";
            },
          },
        },
      },
    }),
    [ex],
  );
  return (
    <div className="h-64" role="img" aria-label={`Kraft-Progression ${ex.exercise}: 1RM, 10RM und Top-Gewicht`}>
      <Chart type="line" data={data} options={options} />
    </div>
  );
}

export default function GymPage() {
  const qc = useQueryClient();
  const [csv, setCsv] = React.useState("");
  const [selectedExercise, setSelectedExercise] = React.useState<string | null>(null);
  const [importMsg, setImportMsg] = React.useState<string | null>(null);

  const statsQ = useQuery<GymStats>({
    queryKey: ["gym-stats"],
    queryFn: async () => {
      const res = await fetch("/api/gym/stats?days=365");
      if (!res.ok) throw new Error("Gym-Statistiken konnten nicht geladen werden");
      return res.json();
    },
  });

  // Gmail-Auto-Import: beim Oeffnen der Seite neue Alpha-Exporte aus dem Postfach
  // ziehen (idempotent). Alle 10 min hoechstens einmal; Button unten refetcht manuell.
  const mailQ = useQuery<MailImportResult>({
    queryKey: ["gym-mail-import"],
    queryFn: async () => {
      const res = await fetch("/api/gym/import-mail", { method: "POST" });
      if (!res.ok) throw new Error("Gmail-Prüfung fehlgeschlagen");
      const json = (await res.json()) as MailImportResult;
      if (json.imported > 0) void qc.invalidateQueries({ queryKey: ["gym-stats"] });
      return json;
    },
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: 0,
  });

  const importM = useMutation<ImportResult, Error, string>({
    mutationFn: async (payload) => {
      const res = await fetch("/api/gym/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: payload }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Import fehlgeschlagen");
      return json;
    },
    onSuccess: (r) => {
      setImportMsg(
        `${r.imported} Sätze importiert (${r.days} Tage, ${r.exercises} Übungen)` +
        (r.warnings.length ? ` — ${r.warnings.join(" ")}` : ""),
      );
      setCsv("");
      void qc.invalidateQueries({ queryKey: ["gym-stats"] });
    },
    onError: (e) => setImportMsg(e.message),
  });

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      setCsv(text);
      importM.mutate(text);
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const stats = statsQ.data;
  const exercises = stats?.exercises ?? [];
  const sessions = stats?.sessions ?? [];
  const selected = exercises.find((e) => e.exercise === selectedExercise) ?? exercises[0] ?? null;
  const hasData = (stats?.totalSets ?? 0) > 0;

  return (
    <div className="space-y-6 pb-24 sm:pb-8">
      <div>
        <Link href="/health" className="mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3 w-3" /> Health
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Dumbbell className="h-5 w-5 text-primary" /> Gym
        </h1>
      </div>

      {hasData && stats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label="Volumen diese Woche" value={`${(stats.current.weekVolume / 1000).toFixed(1)} t`} sub={`${stats.current.weekVolume.toLocaleString("de-AT")} kg`} />
          <Kpi label="Sätze diese Woche" value={String(stats.current.weekSets)} />
          <Kpi label="Trainings diese Woche" value={String(stats.current.weekSessions)} />
          <Kpi label="Sätze gesamt (1 J)" value={String(stats.totalSets)} sub={stats.current.lastImport ? `Import ${new Date(stats.current.lastImport).toLocaleDateString("de-AT")}` : undefined} />
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Upload className="h-4 w-4" /> Alpha-Progression-Export importieren
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="rounded-lg bg-muted/30 p-3 space-y-1.5">
            <p className="text-xs font-medium flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-primary" /> Automatisch per Gmail
            </p>
            <p className="text-xs text-muted-foreground">
              Alpha Progression hat keine API — der schnellste Weg: Export in der App per
              „Teilen&quot; → Gmail an dich selbst senden. Beim Öffnen dieser Seite werden
              CSV-Anhänge der letzten 14 Tage automatisch gefunden und importiert.
            </p>
            <p className="text-[11px] text-muted-foreground">
              {mailQ.isFetching ? (
                <span className="inline-flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Prüfe Postfach…</span>
              ) : mailQ.data ? (
                mailQ.data.imported > 0
                  ? `${mailQ.data.imported} Sätze aus ${mailQ.data.files.length} Mail-Anhang/Anhängen importiert (${mailQ.data.files.join(", ")}).`
                  : `Postfach geprüft (${mailQ.data.messagesChecked} Mails, ${mailQ.data.attachmentsChecked} CSV-Anhänge) — kein neuer Alpha-Export.`
              ) : mailQ.isError ? "Gmail-Prüfung fehlgeschlagen — Konto in /settings verbunden?" : ""}
              {!mailQ.isFetching && (
                <button type="button" onClick={() => void mailQ.refetch()} className="ml-2 underline hover:text-foreground">
                  Jetzt prüfen
                </button>
              )}
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Oder manuell: In der App Profil → Daten exportieren (CSV), Datei hier auswählen
            oder Inhalt einfügen. Bereits importierte Tage werden beim erneuten Import ersetzt.
          </p>
          <Textarea
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            placeholder={"Datum;Übung;Satz;Gewicht;Wiederholungen\n07.07.2026;Bankdrücken;1;80;8\n…"}
            rows={5}
            className="font-data text-xs"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => importM.mutate(csv)}
              disabled={csv.trim().length < 10 || importM.isPending}
            >
              {importM.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Importieren"}
            </Button>
            <label className="inline-flex">
              <input type="file" accept=".csv,.txt" onChange={onFile} className="hidden" />
              <span className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-input px-4 text-sm font-medium hover:bg-accent">
                CSV-Datei wählen…
              </span>
            </label>
            {importMsg && <p className="text-xs text-muted-foreground">{importMsg}</p>}
          </div>
        </CardContent>
      </Card>

      {statsQ.isLoading && (
        <div className="flex justify-center py-16 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>
      )}

      {hasData && stats && (
        <>
          <Card>
            <CardHeader><CardTitle className="text-base">Volumen pro Woche</CardTitle></CardHeader>
            <CardContent><VolumeChart weeks={stats.weeks} /></CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base">Übungen</CardTitle></CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border/60 max-h-96 overflow-y-auto scrollbar-thin">
                  {exercises.map((ex) => (
                    <li key={ex.exercise}>
                      <button
                        type="button"
                        onClick={() => setSelectedExercise(ex.exercise)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 px-5 py-2.5 text-left text-sm transition-colors",
                          selected?.exercise === ex.exercise ? "bg-accent" : "hover:bg-accent/50",
                        )}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{ex.exercise}</span>
                          <span className="text-[11px] text-muted-foreground">
                            zuletzt {fmtDate(ex.lastDate)} · {ex.totalSets} Sätze
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="font-data block text-sm font-semibold">
                            {ex.currentE1rm !== null ? `${ex.currentE1rm} kg` : "—"}
                            <span className="ml-1 text-[10px] font-normal text-muted-foreground">1RM</span>
                          </span>
                          {ex.currentTenRm !== null && (
                            <span className="font-data block text-[11px] text-muted-foreground">
                              {ex.currentTenRm} kg <span className="text-[10px]">10RM</span>
                            </span>
                          )}
                          {ex.deltaE1rm !== null && ex.deltaE1rm !== 0 && (
                            <span className={cn(
                              "inline-flex items-center gap-0.5 text-[11px]",
                              ex.deltaE1rm > 0 ? "text-emerald-500" : "text-muted-foreground",
                            )}>
                              {ex.deltaE1rm > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                              {ex.deltaE1rm > 0 ? "+" : ""}{ex.deltaE1rm} kg
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {selected ? `Progression — ${selected.exercise}` : "Progression"}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {selected && selected.series.length > 1 ? (
                  <ProgressionChart ex={selected} />
                ) : (
                  <p className="py-16 text-center text-sm text-muted-foreground">
                    {selected ? "Noch zu wenige Datenpunkte für einen Verlauf." : "Übung links auswählen."}
                  </p>
                )}
                {selected && (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    1RM/10RM geschätzt nach Epley aus dem besten Set pro Tag; Top-Gewicht = schwerstes Set des Tages.
                    Delta vs. Stand vor 4 Wochen.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Trainings-Übersicht: alle Einheiten mit den jeweiligen Übungen */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Trainings</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <ul className="divide-y divide-border/60 max-h-[36rem] overflow-y-auto scrollbar-thin">
                {sessions.map((s) => (
                  <li key={s.date} className="px-5 py-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-medium capitalize">{fmtSessionDate(s.date)}</p>
                      <p className="text-[11px] text-muted-foreground shrink-0">
                        {s.exerciseCount} Übungen · {s.totalSets} Sätze{s.volume > 0 ? ` · ${(s.volume / 1000).toFixed(1)} t` : ""}
                      </p>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {s.exercises.map((e) => (
                        <button
                          key={e.exercise}
                          type="button"
                          onClick={() => setSelectedExercise(e.exercise)}
                          title="Übung im Verlauf anzeigen"
                          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2 py-1 text-[11px] hover:bg-accent/50 transition-colors"
                        >
                          <span className="font-medium">{e.exercise}</span>
                          <span className="text-muted-foreground">
                            {e.sets}×{e.topWeight !== null ? ` · ${e.topWeight}kg` : ""}{e.topReps !== null ? `×${e.topReps}` : ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </>
      )}

      {!statsQ.isLoading && !hasData && (
        <p className="text-sm text-muted-foreground">
          Noch keine Kraft-Daten — importiere oben deinen ersten Alpha-Progression-Export.
        </p>
      )}
    </div>
  );
}
