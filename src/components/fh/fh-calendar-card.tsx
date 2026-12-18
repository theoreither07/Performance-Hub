"use client";

/**
 * Stundenplan -> Google-Kalender: Link aus dem CIS hinterlegen, Abgleich-Status,
 * "Jetzt abgleichen". Der Link selbst wird nie wieder angezeigt (enthaelt ein Token).
 */
import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

interface SyncResult {
  ok: boolean;
  at: string;
  feedEvents: number;
  inserted: number;
  updated: number;
  deleted: number;
  unchanged: number;
  warnings: string[];
  error?: string;
}
interface Status { connected: boolean; host: string | null; lastSync: SyncResult | null }

function ago(iso: string) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "gerade eben";
  if (min < 60) return `vor ${min} Min`;
  if (min < 48 * 60) return `vor ${Math.round(min / 60)} Std`;
  return `vor ${Math.round(min / 1440)} Tagen`;
}

async function call(method: "GET" | "PUT" | "POST", body?: unknown): Promise<Status> {
  const res = await fetch("/api/fh/calendar", {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export function FhCalendarCard() {
  const qc = useQueryClient();
  const q = useQuery<Status>({ queryKey: ["fh-calendar"], queryFn: () => call("GET") });
  const [editing, setEditing] = React.useState(false);
  const [url, setUrl] = React.useState("");

  const after = { onSuccess: (s: Status) => { qc.setQueryData(["fh-calendar"], s); setEditing(false); setUrl(""); } };
  const save = useMutation({ mutationFn: (icalUrl: string | null) => call("PUT", { icalUrl }), ...after });
  const sync = useMutation({ mutationFn: () => call("POST"), ...after });

  const s = q.data;
  const last = s?.lastSync;
  const busy = save.isPending || sync.isPending;
  const err = (save.error ?? sync.error) as Error | null;

  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarCheck className="h-4 w-4 text-primary" /> Stundenplan im Kalender
        </h2>
        {s?.connected && (
          <span className="text-xs text-muted-foreground">verbunden · {s.host}</span>
        )}
      </div>
      <div className="space-y-4 p-5 text-sm">
        {q.isLoading ? (
          <div className="h-16 animate-pulse rounded-md bg-secondary" />
        ) : !s?.connected || editing ? (
          <>
            <p className="text-muted-foreground">
              Deine Lehrveranstaltungen landen automatisch in deinem Google-Kalender (und damit am Handy).
              Fällt etwas aus oder wird verschoben, zieht der Abgleich das stündlich nach.
            </p>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Im <b className="font-medium text-foreground">CIS</b> anmelden → <b className="font-medium text-foreground">Mein CIS</b> → <b className="font-medium text-foreground">LV-Plan</b>.</li>
              <li>Beim Kalender-Symbol den <b className="font-medium text-foreground">iCal-Export</b> suchen und die Link-Adresse kopieren.</li>
              <li>Hier einfügen. Der Link ist persönlich — er wird nur gespeichert, nie angezeigt.</li>
            </ol>
            <form
              className="flex gap-2"
              onSubmit={(e) => { e.preventDefault(); if (url.trim()) save.mutate(url.trim()); }}
            >
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://cis.technikum-wien.at/… oder webcal://…"
                autoComplete="off"
                className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button type="submit" size="sm" disabled={!url.trim() || busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verbinden"}
              </Button>
              {editing && (
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Abbrechen</Button>
              )}
            </form>
          </>
        ) : (
          <>
            {last ? (
              <div className={cn("rounded-lg px-3 py-2.5", last.ok ? "bg-accent" : "bg-red-50")}>
                {last.ok ? (
                  <p>
                    <span className="font-medium">Abgeglichen {ago(last.at)}</span>
                    <span className="text-muted-foreground">
                      {" "}· {last.inserted} neu · {last.updated} geändert · {last.deleted} entfernt · {last.unchanged} unverändert
                    </span>
                  </p>
                ) : (
                  <p className="text-red-700">
                    <span className="font-medium">Abgleich fehlgeschlagen ({ago(last.at)}):</span> {last.error}
                  </p>
                )}
                {last.warnings?.length > 0 && (
                  <ul className="mt-1.5 list-disc pl-5 text-xs text-amber-700">
                    {last.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground">Noch kein Abgleich gelaufen.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => sync.mutate()} disabled={busy}>
                {sync.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
                Jetzt abgleichen
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)} disabled={busy}>Link ändern</Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  if (confirm("Abgleich ausschalten? Bereits eingetragene Termine bleiben im Kalender.")) save.mutate(null);
                }}
              >
                Ausschalten
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Läuft automatisch stündlich (solange dein PC an ist) und bei jedem FH-Briefing. Termine erscheinen
              salbeigrün im Hauptkalender; deine eigenen Termine werden nie angefasst.
            </p>
          </>
        )}
        {err && <p className="text-sm text-red-700">{err.message}</p>}
      </div>
    </section>
  );
}
