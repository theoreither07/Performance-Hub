"use client";

/**
 * Interaktives Zeitraster fuer die Kalender-Ansicht — analog zum Wochenplaner,
 * aber auf echten Google-Kalender-Events. Unterstuetzt:
 *  - Drag zum Verschieben (15-Min-Raster, Dauer bleibt) → PATCH
 *  - Klick auf ein Event → Bearbeiten (Titel/Start/Dauer) + Loeschen
 *  - Klick auf freie Fläche → neues Event an dieser Uhrzeit anlegen
 *  - Business-Events (kein Schreibrecht) sind read-only
 * Schreibt direkt in den Google-Kalender und aktualisiert die Ansicht.
 */
import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, isSameDay, isToday } from "date-fns";
import { de } from "@/lib/i18n/date-locale";
import { Loader2, Trash2, Sun, Dumbbell, Lock } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { CalendarEvent } from "@/types/domain";
import { CATEGORY_META, CATEGORY_ORDER, categoryOf, type EventCategory } from "@/lib/calendar/categories";
import { cn } from "@/lib/utils/cn";

const HOUR_START = 6;
const HOUR_END = 24;
const ROW_H = 44;
const TOTAL = (HOUR_END - HOUR_START) * ROW_H;
const DAY_MIN = HOUR_START * 60;
const END_MIN = HOUR_END * 60;

const DURATION_OPTIONS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240];
const durLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`);

const minFromMidnight = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes(); };
const durationMin = (s: string, e: string) => Math.max(5, Math.round((new Date(e).getTime() - new Date(s).getTime()) / 60000));
const hmToMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const minToHm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m) % 60).padStart(2, "0")}`;

/** Baut ein ISO (UTC) aus Basistag + Minuten-ab-Mitternacht in lokaler Zeit. */
function isoAt(baseDay: Date, minutes: number): string {
  const d = new Date(baseDay);
  d.setHours(0, 0, 0, 0);
  return new Date(d.getTime() + minutes * 60000).toISOString();
}

// ---- Overlap-Layout: ueberlappende Events in Spalten aufteilen ----
interface Placed { ev: CalendarEvent; startM: number; endM: number; col: number; cols: number }
function layoutDay(events: CalendarEvent[]): Placed[] {
  const items = events
    .map((ev) => ({ ev, startM: minFromMidnight(ev.start), endM: Math.max(minFromMidnight(ev.start) + 15, minFromMidnight(ev.end)) }))
    .sort((a, b) => a.startM - b.startM || a.endM - b.endM);
  const placed: Placed[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;
  const flush = () => {
    if (cluster.length === 0) return;
    const cols: number[] = []; // je Spalte: endM des letzten Events
    const assigned = cluster.map((it) => {
      let c = cols.findIndex((end) => end <= it.startM);
      if (c === -1) { c = cols.length; cols.push(it.endM); } else { cols[c] = it.endM; }
      return { ...it, col: c };
    });
    const cols_ = cols.length;
    for (const a of assigned) placed.push({ ...a, cols: cols_ });
    cluster = [];
    clusterEnd = -1;
  };
  for (const it of items) {
    if (cluster.length > 0 && it.startM >= clusterEnd) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.endM);
  }
  flush();
  return placed;
}


export function CalendarGrid({ events, days }: { events: CalendarEvent[]; days: Date[] }) {
  const qc = useQueryClient();
  const [editTarget, setEditTarget] = React.useState<CalendarEvent | null>(null);
  const [createAt, setCreateAt] = React.useState<{ day: Date; startMin: number } | null>(null);
  const [msg, setMsg] = React.useState<string | null>(null);

  // Optimistisch alle gecachten calendar-range-Ergebnisse anpassen, damit die
  // UI sofort stimmt — unabhaengig davon, wie schnell Google die Aenderung listet.
  const patchCache = React.useCallback((fn: (evts: CalendarEvent[]) => CalendarEvent[]) => {
    qc.setQueriesData<{ events: CalendarEvent[] }>({ queryKey: ["calendar-range"] }, (old) =>
      old ? { ...old, events: fn(old.events) } : old,
    );
  }, [qc]);
  const invalidateNow = React.useCallback(() => qc.invalidateQueries({ queryKey: ["calendar-range"] }), [qc]);
  // Google braucht ein paar Sekunden bis Create/Delete in events.list auftaucht —
  // erst verzoegert mit dem Server abgleichen, damit die optimistische Ansicht nicht zurueckspringt.
  const reconcileLater = React.useCallback(() => {
    window.setTimeout(() => qc.invalidateQueries({ queryKey: ["calendar-range"] }), 5000);
  }, [qc]);

  const move = useMutation({
    mutationFn: async (a: { ev: CalendarEvent; startISO: string; endISO: string }) => {
      const res = await fetch("/api/calendar/event", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountEmail: a.ev.accountEmail, calendarId: a.ev.calendarId, eventId: a.ev.googleEventId, startISO: a.startISO, endISO: a.endISO }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? "Verschieben fehlgeschlagen");
    },
    onMutate: (a) => { patchCache((evts) => evts.map((e) => (e.id === a.ev.id ? { ...e, start: a.startISO, end: a.endISO } : e))); },
    onSuccess: () => { setMsg("Verschoben."); reconcileLater(); },
    onError: (e) => { setMsg((e as Error).message); invalidateNow(); },
  });

  const update = useMutation({
    mutationFn: async (a: { ev: CalendarEvent; title: string; startISO: string; endISO: string; category: EventCategory }) => {
      const res = await fetch("/api/calendar/event", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountEmail: a.ev.accountEmail, calendarId: a.ev.calendarId, eventId: a.ev.googleEventId, title: a.title, startISO: a.startISO, endISO: a.endISO, category: a.category }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? "Bearbeiten fehlgeschlagen");
    },
    onMutate: (a) => { patchCache((evts) => evts.map((e) => (e.id === a.ev.id ? { ...e, title: a.title, start: a.startISO, end: a.endISO, category: a.category } : e))); },
    onSuccess: () => { setMsg("Gespeichert."); setEditTarget(null); reconcileLater(); },
    onError: (e) => { setMsg((e as Error).message); invalidateNow(); },
  });

  const remove = useMutation({
    mutationFn: async (ev: CalendarEvent) => {
      const res = await fetch("/api/calendar/event", {
        method: "DELETE", headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountEmail: ev.accountEmail, calendarId: ev.calendarId, eventId: ev.googleEventId }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? "Loeschen fehlgeschlagen");
    },
    onMutate: (ev) => { patchCache((evts) => evts.filter((e) => e.id !== ev.id)); },
    onSuccess: () => { setMsg("Gelöscht."); setEditTarget(null); reconcileLater(); },
    onError: (e) => { setMsg((e as Error).message); invalidateNow(); },
  });

  const create = useMutation({
    mutationFn: async (a: { title: string; startISO: string; endISO: string; category: EventCategory }) => {
      const res = await fetch("/api/calendar/event", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(a),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? "Anlegen fehlgeschlagen");
      return data as { id?: string; accountEmail?: string };
    },
    onSuccess: (data, vars) => {
      // Sofort optimistisch einfuegen (mit echter Google-ID), damit der Termin nicht
      // „verschwindet" bis Google ihn listet — daher fuehlte sich Anlegen unzuverlaessig an.
      if (data.id) {
        patchCache((evts) => [
          ...evts,
          {
            id: `PRIVATE-primary-${data.id}`,
            accountEmail: data.accountEmail ?? "",
            accountKind: "PRIVATE",
            title: vars.title,
            start: vars.startISO,
            end: vars.endISO,
            allDay: false,
            calendarId: "primary",
            googleEventId: data.id,
            category: vars.category,
            writable: true,
          },
        ]);
      }
      setMsg("Termin angelegt."); setCreateAt(null); reconcileLater();
    },
    onError: (e) => setMsg((e as Error).message),
  });

  return (
    <div className="space-y-2">
      {msg && <p className="text-xs text-muted-foreground px-1">{msg}</p>}

      <div className="rounded-xl border border-border overflow-x-auto bg-card">
        {/* Kopfzeile mit Wochentagen */}
        <div className="grid sticky top-0 z-20 bg-card/95 backdrop-blur border-b border-border" style={{ gridTemplateColumns: `48px repeat(${days.length}, minmax(90px, 1fr))` }}>
          <div />
          {days.map((d) => (
            <div key={d.toISOString()} className={cn("px-2 py-2 text-center border-l border-border/40", isToday(d) && "bg-primary/10")}>
              <p className="text-[11px] text-muted-foreground uppercase tracking-wide">{format(d, "EEE", { locale: de })}</p>
              <p className={cn("text-sm font-semibold tabular-nums", isToday(d) && "text-primary")}>{format(d, "d.", { locale: de })}</p>
            </div>
          ))}
        </div>

        {/* Ganztags-Streifen */}
        <AllDayStrip days={days} events={events} />

        {/* Zeitraster */}
        <div className="grid" style={{ gridTemplateColumns: `48px repeat(${days.length}, minmax(90px, 1fr))` }}>
          {/* Stundenachse */}
          <div className="relative" style={{ height: TOTAL }}>
            {Array.from({ length: HOUR_END - HOUR_START + 1 }, (_, i) => HOUR_START + i).map((h) => (
              <div key={h} className="absolute right-1 text-[10px] text-muted-foreground tabular-nums" style={{ top: (h - HOUR_START) * ROW_H - 6 }}>
                {String(h % 24).padStart(2, "0")}:00
              </div>
            ))}
          </div>

          {days.map((day) => {
            const dayEvents = events.filter((e) => !e.allDay && isSameDay(new Date(e.start), day));
            const placed = layoutDay(dayEvents);
            return (
              <DayColumn
                key={day.toISOString()}
                day={day}
                placed={placed}
                onCreate={(startMin) => setCreateAt({ day, startMin })}
                onEdit={(ev) => setEditTarget(ev)}
                onMove={(ev, newStartMin) => {
                  const dur = durationMin(ev.start, ev.end);
                  move.mutate({ ev, startISO: isoAt(day, newStartMin), endISO: isoAt(day, newStartMin + dur) });
                }}
                moving={move.isPending}
              />
            );
          })}
        </div>
      </div>

      <EditEventDialog
        ev={editTarget}
        onClose={() => setEditTarget(null)}
        onSave={(title, startMin, dur, category) => {
          if (!editTarget) return;
          const day = new Date(editTarget.start);
          update.mutate({ ev: editTarget, title, startISO: isoAt(day, startMin), endISO: isoAt(day, startMin + dur), category });
        }}
        onDelete={() => editTarget && remove.mutate(editTarget)}
        saving={update.isPending}
        deleting={remove.isPending}
      />
      <CreateEventDialog
        target={createAt}
        onClose={() => setCreateAt(null)}
        onCreate={(title, startMin, dur, category) => {
          if (!createAt) return;
          create.mutate({ title, startISO: isoAt(createAt.day, startMin), endISO: isoAt(createAt.day, startMin + dur), category });
        }}
        saving={create.isPending}
      />
    </div>
  );
}

function AllDayStrip({ days, events }: { days: Date[]; events: CalendarEvent[] }) {
  const has = events.some((e) => e.allDay);
  if (!has) return null;
  return (
    <div className="grid border-b border-border/60" style={{ gridTemplateColumns: `48px repeat(${days.length}, minmax(90px, 1fr))` }}>
      <div className="text-[9px] text-muted-foreground px-1 py-1 flex items-center justify-end">ganzt.</div>
      {days.map((day) => {
        const ad = events.filter((e) => e.allDay && isSameDay(new Date(e.start), day));
        return (
          <div key={day.toISOString()} className="border-l border-border/40 p-1 space-y-0.5 min-h-[26px]">
            {ad.map((e) => (
              <div key={e.id} className="flex items-center gap-1 rounded px-1 py-0.5 text-[10px] bg-priv/15 border border-priv/30 text-priv truncate" title={e.title}>
                <Sun className="h-2.5 w-2.5 shrink-0" /> <span className="truncate">{e.title}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function DayColumn({
  day, placed, onCreate, onEdit, onMove, moving,
}: {
  day: Date;
  placed: Placed[];
  onCreate: (startMin: number) => void;
  onEdit: (ev: CalendarEvent) => void;
  onMove: (ev: CalendarEvent, newStartMin: number) => void;
  moving: boolean;
}) {
  const handleBg = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const raw = DAY_MIN + (y / ROW_H) * 60;
    const snapped = Math.min(END_MIN - 60, Math.max(DAY_MIN, Math.round(raw / 15) * 15));
    onCreate(snapped);
  };

  return (
    <div className="relative border-l border-border/40" style={{ height: TOTAL }}>
      {Array.from({ length: HOUR_END - HOUR_START }, (_, i) => i).map((i) => (
        <div key={i} className="absolute left-0 right-0 border-b border-border/15" style={{ top: i * ROW_H, height: ROW_H }} />
      ))}
      <div className="absolute inset-0 cursor-copy" onClick={handleBg} title="Klicken für neuen Termin" />
      {placed.map((p) => (
        <EventBlock key={p.ev.id} placed={p} onEdit={() => onEdit(p.ev)} onMove={(m) => onMove(p.ev, m)} moving={moving} />
      ))}
    </div>
  );
}

function EventBlock({ placed, onEdit, onMove, moving }: { placed: Placed; onEdit: () => void; onMove: (newStartMin: number) => void; moving: boolean }) {
  const { ev, startM, endM, col, cols } = placed;
  const editable = Boolean(ev.writable && ev.googleEventId && !ev.recurring);
  const cat = categoryOf(ev);
  const cls = CATEGORY_META[cat].block;
  const Icon = cat === "training" ? Dumbbell : undefined;

  const topBase = Math.max(0, (startM - DAY_MIN) / 60 * ROW_H);
  const height = Math.max(22, (endM - startM) / 60 * ROW_H);
  const leftPct = (col / cols) * 100;
  const widthPct = 100 / cols;

  const dur = endM - startM;
  const dragRef = React.useRef<{ id: number; originY: number; active: boolean } | null>(null);
  const suppress = React.useRef(false);
  const [preview, setPreview] = React.useState<number | null>(null);

  const clamp = React.useCallback((m: number) => Math.min(END_MIN - dur, Math.max(DAY_MIN, Math.round(m / 15) * 15)), [dur]);

  const down = (e: React.PointerEvent) => {
    if (!editable || (e.pointerType === "mouse" && e.button !== 0)) return;
    dragRef.current = { id: e.pointerId, originY: e.clientY, active: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const mv = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.originY;
    if (!d.active && Math.abs(dy) > 5) d.active = true;
    if (d.active) setPreview(clamp(startM + (dy / ROW_H) * 60));
  };
  const finish = (commit: boolean) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.active) {
      suppress.current = true;
      window.setTimeout(() => { suppress.current = false; }, 60);
      if (commit && preview !== null && preview !== startM) onMove(preview);
    }
    setPreview(null);
  };

  const dragging = preview !== null;
  const showStart = dragging ? preview! : startM;

  return (
    <div
      onClick={(e) => { e.stopPropagation(); if (suppress.current) return; if (editable) onEdit(); }}
      onPointerDown={down}
      onPointerMove={mv}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      className={cn(
        "absolute rounded-md border px-1.5 py-1 text-[10px] overflow-hidden text-foreground",
        cls,
        editable ? "cursor-grab" : "cursor-default",
        dragging ? "z-30 ring-2 ring-primary/70 cursor-grabbing shadow-lg opacity-95" : "transition-all",
        moving && "opacity-70",
      )}
      style={{
        top: dragging ? Math.max(0, (showStart - DAY_MIN) / 60 * ROW_H) : topBase,
        height,
        left: `calc(${leftPct}% + 2px)`,
        width: `calc(${widthPct}% - 4px)`,
        touchAction: editable ? "none" : undefined,
      }}
      title={editable ? "Klicken zum Bearbeiten · Ziehen zum Verschieben" : ev.recurring ? "Serientermin — im Google-Kalender bearbeiten" : "Nur-Lesen"}
    >
      <div className="flex items-center gap-1">
        {Icon ? <Icon className="h-2.5 w-2.5 shrink-0" /> : !editable && ev.recurring ? <Lock className="h-2.5 w-2.5 shrink-0 opacity-60" /> : null}
        <span className="font-semibold truncate leading-tight">{ev.title}</span>
      </div>
      <span className={cn("text-[9px] tabular-nums", dragging ? "font-semibold text-primary" : "opacity-80")}>
        {minToHm(showStart)}–{minToHm(showStart + dur)}
      </span>
    </div>
  );
}

function CategorySelect({ value, onChange }: { value: EventCategory; onChange: (c: EventCategory) => void }) {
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

function EditEventDialog({
  ev, onClose, onSave, onDelete, saving, deleting,
}: {
  ev: CalendarEvent | null;
  onClose: () => void;
  onSave: (title: string, startMin: number, dur: number, category: EventCategory) => void;
  onDelete: () => void;
  saving: boolean;
  deleting: boolean;
}) {
  const [title, setTitle] = React.useState("");
  const [start, setStart] = React.useState("");
  const [dur, setDur] = React.useState(60);
  const [category, setCategory] = React.useState<EventCategory>("private");
  const [confirmDel, setConfirmDel] = React.useState(false);

  React.useEffect(() => {
    if (ev) {
      setTitle(ev.title);
      setStart(minToHm(minFromMidnight(ev.start)));
      setDur(durationMin(ev.start, ev.end));
      setCategory(categoryOf(ev));
      setConfirmDel(false);
    }
  }, [ev]);

  const busy = saving || deleting;
  const opts = DURATION_OPTIONS.includes(dur) ? DURATION_OPTIONS : [dur, ...DURATION_OPTIONS].sort((a, b) => a - b);

  return (
    <Dialog open={!!ev} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Termin bearbeiten</DialogTitle>
          <DialogDescription>{ev ? format(new Date(ev.start), "EEEE, d. MMM", { locale: de }) : ""}</DialogDescription>
        </DialogHeader>
        {ev && (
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
            <div className="flex items-center justify-between gap-2 pt-2">
              {confirmDel ? (
                <div className="flex items-center gap-2">
                  <Button variant="destructive" size="sm" disabled={busy} onClick={onDelete}>
                    {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Wirklich löschen"}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDel(false)}>Zurück</Button>
                </div>
              ) : (
                <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setConfirmDel(true)}>
                  <Trash2 className="h-4 w-4 mr-1.5" /> Löschen
                </Button>
              )}
              <Button size="sm" disabled={busy || !title.trim() || !start} onClick={() => onSave(title.trim(), hmToMin(start), dur, category)}>
                {saving ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Speichere...</> : "Speichern"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CreateEventDialog({
  target, onClose, onCreate, saving,
}: {
  target: { day: Date; startMin: number } | null;
  onClose: () => void;
  onCreate: (title: string, startMin: number, dur: number, category: EventCategory) => void;
  saving: boolean;
}) {
  const [title, setTitle] = React.useState("");
  const [start, setStart] = React.useState("");
  const [dur, setDur] = React.useState(60);
  const [category, setCategory] = React.useState<EventCategory>("private");

  React.useEffect(() => {
    if (target) { setTitle(""); setStart(minToHm(target.startMin)); setDur(60); setCategory("private"); }
  }, [target]);

  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Neuer Termin</DialogTitle>
          <DialogDescription>{target ? format(target.day, "EEEE, d. MMM", { locale: de }) : ""}</DialogDescription>
        </DialogHeader>
        {target && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Titel</label>
              <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z.B. Zahnarzt" />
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
                  {DURATION_OPTIONS.map((m) => <option key={m} value={m}>{durLabel(m)}</option>)}
                </select>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" disabled={saving} onClick={onClose}>Abbrechen</Button>
              <Button size="sm" disabled={saving || !title.trim() || !start} onClick={() => onCreate(title.trim(), hmToMin(start), dur, category)}>
                {saving ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Lege an...</> : "Anlegen"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
