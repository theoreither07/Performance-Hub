"use client";

/**
 * Wiederverwendbarer Dialog zum Bearbeiten/Loeschen eines echten Google-Kalender-
 * Events — selbststaendig (eigene Mutationen). Wird in der Kalender-Ansicht UND im
 * Wochenplaner benutzt, damit sich dort jeder angezeigte Termin (auch coach- oder
 * Reclaim-Events) editieren und loeschen laesst.
 */
import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { de } from "@/lib/i18n/date-locale";
import { Loader2, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { CalendarEvent } from "@/types/domain";
import { CATEGORY_META, CATEGORY_ORDER, categoryOf, type EventCategory } from "@/lib/calendar/categories";
import { DURATION_OPTIONS, durLabel, hmToMin, minToHm, minFromMidnight, durationMin, isoAt } from "@/lib/calendar/time";
import { cn } from "@/lib/utils/cn";

export function CategorySelect({ value, onChange }: { value: EventCategory; onChange: (c: EventCategory) => void }) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-muted-foreground">Kategorie</label>
      <div className="grid grid-cols-2 gap-1.5">
        {CATEGORY_ORDER.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors",
              value === c ? CATEGORY_META[c].block + " ring-1 ring-primary/50" : "border-border text-muted-foreground hover:bg-accent/40",
            )}
          >
            <span className={cn("h-2.5 w-2.5 rounded-full shrink-0", CATEGORY_META[c].dot)} />
            {CATEGORY_META[c].label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Bearbeitet/loescht das uebergebene Event. Nicht-schreibbare (Business, Serien)
 * Events bekommen einen Hinweis statt Formular.
 */
export function CalendarEventEditDialog({ ev, onClose }: { ev: CalendarEvent | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = React.useState("");
  const [start, setStart] = React.useState("");
  const [dur, setDur] = React.useState(60);
  const [category, setCategory] = React.useState<EventCategory>("private");
  const [confirmDel, setConfirmDel] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (ev) {
      setTitle(ev.title);
      setStart(minToHm(minFromMidnight(ev.start)));
      setDur(durationMin(ev.start, ev.end));
      setCategory(categoryOf(ev));
      setConfirmDel(false);
      setErr(null);
    }
  }, [ev]);

  const patchCache = (fn: (evts: CalendarEvent[]) => CalendarEvent[]) =>
    qc.setQueriesData<{ events: CalendarEvent[] }>({ queryKey: ["calendar-range"] }, (old) => (old ? { ...old, events: fn(old.events) } : old));
  const reconcileLater = () => window.setTimeout(() => qc.invalidateQueries({ queryKey: ["calendar-range"] }), 5000);

  const update = useMutation({
    mutationFn: async (a: { startISO: string; endISO: string }) => {
      const res = await fetch("/api/calendar/event", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountEmail: ev!.accountEmail, calendarId: ev!.calendarId, eventId: ev!.googleEventId, title, startISO: a.startISO, endISO: a.endISO, category }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? "Bearbeiten fehlgeschlagen");
    },
    onMutate: (a) => { patchCache((evts) => evts.map((e) => (e.id === ev!.id ? { ...e, title, start: a.startISO, end: a.endISO, category } : e))); },
    onSuccess: () => { reconcileLater(); onClose(); },
    onError: (e) => { setErr((e as Error).message); qc.invalidateQueries({ queryKey: ["calendar-range"] }); },
  });

  const remove = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/calendar/event", {
        method: "DELETE", headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountEmail: ev!.accountEmail, calendarId: ev!.calendarId, eventId: ev!.googleEventId }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? "Loeschen fehlgeschlagen");
    },
    onMutate: () => { patchCache((evts) => evts.filter((e) => e.id !== ev!.id)); },
    onSuccess: () => { reconcileLater(); onClose(); },
    onError: (e) => { setErr((e as Error).message); qc.invalidateQueries({ queryKey: ["calendar-range"] }); },
  });

  const busy = update.isPending || remove.isPending;
  const editable = Boolean(ev?.writable && ev?.googleEventId && !ev?.recurring);
  const opts = DURATION_OPTIONS.includes(dur) ? DURATION_OPTIONS : [dur, ...DURATION_OPTIONS].sort((a, b) => a - b);

  const save = () => {
    if (!ev) return;
    const day = new Date(ev.start);
    const startMin = hmToMin(start);
    update.mutate({ startISO: isoAt(day, startMin), endISO: isoAt(day, startMin + dur) });
  };

  return (
    <Dialog open={!!ev} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Termin bearbeiten</DialogTitle>
          <DialogDescription>{ev ? format(new Date(ev.start), "EEEE, d. MMM", { locale: de }) : ""}</DialogDescription>
        </DialogHeader>
        {ev && !editable && (
          <div className="space-y-3 text-sm">
            <p className="font-medium">{ev.title}</p>
            <p className="text-muted-foreground text-xs">
              {ev.recurring
                ? "Serientermin — bitte direkt im Google-Kalender bearbeiten (sonst zerbricht die Wiederholung)."
                : "Dieser Termin liegt in einem Kalender ohne Schreibrecht und kann hier nicht geändert werden."}
            </p>
            <div className="flex justify-end"><Button size="sm" variant="ghost" onClick={onClose}>Schließen</Button></div>
          </div>
        )}
        {ev && editable && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Titel</label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <CategorySelect value={category} onChange={setCategory} />
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Beginn</label>
                <Input type="time" step={300} value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Dauer</label>
                <select value={dur} onChange={(e) => setDur(Number(e.target.value))} className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {opts.map((m) => <option key={m} value={m}>{durLabel(m)}</option>)}
                </select>
              </div>
            </div>
            {err && <p className="text-xs text-red-400">{err}</p>}
            <div className="flex items-center justify-between gap-2 pt-2">
              {confirmDel ? (
                <div className="flex items-center gap-2">
                  <Button variant="destructive" size="sm" disabled={busy} onClick={() => remove.mutate()}>
                    {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Wirklich löschen"}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDel(false)}>Zurück</Button>
                </div>
              ) : (
                <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setConfirmDel(true)}>
                  <Trash2 className="h-4 w-4 mr-1.5" /> Löschen
                </Button>
              )}
              <Button size="sm" disabled={busy || !title.trim() || !start} onClick={save}>
                {update.isPending ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Speichere...</> : "Speichern"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
