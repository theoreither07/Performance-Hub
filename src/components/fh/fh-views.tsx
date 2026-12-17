"use client";

/**
 * FH-Ansichten (Briefing, Abgaben, Stundenplan) — Daten kommen aus dem
 * Claude-Briefing "Startnummer & Semester" via /api/mcp/fh-sync.
 */
import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { de } from "date-fns/locale";
import { ArrowRight, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface FhDeadline {
  id: string;
  title: string;
  course: string | null;
  due: string | null;
  url: string | null;
  kind: string | null;
  graded: boolean | null;
  goalId: string | null;
  done: boolean;
}
interface ScheduleEntry { from?: string; to?: string; name?: string; course?: string; room?: string; lecturer?: string; flag?: string }
interface ScheduleDay { id: string; entries?: ScheduleEntry[]; notes?: string[] }
type BriefingItem = string | { text?: string; lead?: string };
interface Briefing { summary?: string; highlights?: BriefingItem[]; missed?: BriefingItem[]; generatedAt?: string }
interface Sport { vo2maxRun?: number; vo2maxBike?: number; lthr?: number; races?: { name?: string; date?: string; note?: string }[]; note?: string }
export interface FhData {
  updatedAt: string | null;
  schedule: ScheduleDay[];
  briefing: Briefing | null;
  briefingDate: string | null;
  meta: Record<string, string> | null;
  sport: Sport | null;
  deadlines: FhDeadline[];
}

export function useFh() {
  return useQuery<FhData>({
    queryKey: ["fh"],
    queryFn: async () => {
      const r = await fetch("/api/fh");
      if (!r.ok) throw new Error("fh");
      return r.json();
    },
    staleTime: 60_000,
  });
}

function itemText(it: BriefingItem) {
  return typeof it === "string" ? { lead: null, text: it } : { lead: it.lead ?? null, text: it.text ?? "" };
}

export function relDays(iso: string) {
  const n = differenceInCalendarDays(parseISO(iso), new Date());
  if (n < 0) return { label: "vorbei", n };
  if (n === 0) return { label: "heute", n };
  if (n === 1) return { label: "morgen", n };
  return { label: `in ${n} Tagen`, n };
}

export function upcoming(deadlines: FhDeadline[], limit = 99) {
  return deadlines
    .filter((d) => d.due && differenceInCalendarDays(parseISO(d.due), new Date()) >= 0 && !d.done)
    .slice(0, limit);
}

/* ---------- Briefing ---------- */

export function BriefingBody({ data }: { data: FhData }) {
  const today = format(new Date(), "yyyy-MM-dd");
  const b = data.briefingDate === today ? data.briefing : null;
  if (!b) {
    return (
      <p className="text-sm text-muted-foreground">
        Für heute gibt es noch kein Briefing. Es kommt, sobald Claude morgens Moodle, CIS und die FH-Mails durchgegangen ist.
      </p>
    );
  }
  const items = [
    ...(b.highlights ?? []).map((i) => ({ ...itemText(i), missed: false })),
    ...(b.missed ?? []).map((i) => ({ ...itemText(i), missed: true })),
  ];
  return (
    <div className="space-y-3">
      {b.summary && <p className="text-[15px] font-medium leading-snug">{b.summary}</p>}
      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((it, i) => (
            <li key={i} className="flex gap-2.5 text-sm text-muted-foreground">
              <span className={cn("mt-2 h-1.5 w-1.5 shrink-0 rounded-full", it.missed ? "bg-amber-500" : "bg-primary")} />
              <span>
                {it.lead && <b className="font-semibold text-foreground">{it.lead} </b>}
                {it.text}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- Abgaben ---------- */

export function DeadlineList({ items }: { items: FhDeadline[] }) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">Keine anstehenden Abgaben.</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {items.map((d) => {
        const r = d.due ? relDays(d.due) : null;
        const urgent = r && r.n <= 2;
        const soon = r && r.n > 2 && r.n <= 7;
        return (
          <li key={d.id} className="flex items-start gap-4 py-3 first:pt-0 last:pb-0">
            <div className="w-20 shrink-0 text-xs font-data leading-tight">
              <span className={cn("block font-semibold", urgent ? "text-red-600" : soon ? "text-amber-700" : "text-foreground")}>
                {r?.label ?? "offen"}
              </span>
              {d.due && <span className="text-muted-foreground">{format(parseISO(d.due), "EEE d.M.", { locale: de })}</span>}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-snug">
                {d.url ? (
                  <a href={d.url} target="_blank" rel="noopener noreferrer" className="hover:text-primary inline-flex items-center gap-1">
                    {d.title} <ExternalLink className="h-3 w-3 opacity-60" />
                  </a>
                ) : d.title}
              </p>
              <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                {d.course && <span className="text-muted-foreground uppercase tracking-wide">{d.course}</span>}
                {d.graded === true && <span className="rounded-full bg-red-50 px-2 text-red-700">zählt zur Note</span>}
                {d.kind && <span className="rounded-full bg-secondary px-2 text-muted-foreground">{d.kind}</span>}
              </div>
            </div>
            {d.goalId && (
              <Link href={`/goals?focus=${d.goalId}`} className="text-xs text-muted-foreground hover:text-primary shrink-0" title="Auf der Zielkarte zeigen">
                Ziel <ArrowRight className="inline h-3 w-3" />
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ---------- Stundenplan ---------- */

export function ScheduleList({ days, limit = 5 }: { days: ScheduleDay[]; limit?: number }) {
  const today = format(new Date(), "yyyy-MM-dd");
  const list = [...days].filter((d) => d.id >= today).sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit);
  if (list.length === 0) return <p className="text-sm text-muted-foreground">Kein Stundenplan gespeichert.</p>;
  return (
    <div className="space-y-5">
      {list.map((d) => (
        <div key={d.id}>
          <p className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
            {format(parseISO(d.id), "EEEE d. MMMM", { locale: de })}
            {d.id === today && <span className="rounded-full bg-accent px-2 normal-case tracking-normal text-accent-foreground">heute</span>}
          </p>
          <ul className="space-y-2">
            {(d.entries ?? []).map((e, i) => (
              <li key={i} className="grid grid-cols-[92px_1fr] gap-3 text-sm">
                <span className="font-data text-muted-foreground">{e.from}{e.to ? `–${e.to}` : ""}</span>
                <div>
                  <p className="font-medium">{e.name || e.course}</p>
                  <p className="text-xs text-muted-foreground">
                    {[e.name ? e.course : null, e.room, e.lecturer].filter(Boolean).join(" · ")}
                  </p>
                  {e.flag && <span className="mt-1 inline-block rounded-full bg-amber-50 px-2 text-[11px] text-amber-700">{e.flag}</span>}
                </div>
              </li>
            ))}
            {(d.notes ?? []).map((n, i) => (
              <li key={`n${i}`} className="grid grid-cols-[92px_1fr] gap-3 text-sm">
                <span className="text-muted-foreground">Termin</span>
                <p className="font-medium">{n}</p>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function SyncStamp({ data }: { data: FhData }) {
  if (!data.updatedAt) return null;
  return (
    <span className="text-xs text-muted-foreground">
      Stand {format(parseISO(data.updatedAt), "d.M. HH:mm")}
    </span>
  );
}

/* ---------- Startseiten-Block ---------- */

export function FhTodayWidget() {
  const q = useFh();
  if (!q.data) return null;
  const next = upcoming(q.data.deadlines, 4);
  if (!q.data.updatedAt) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-5 space-y-4" aria-labelledby="fh-today-h">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="fh-today-h" className="text-base font-semibold">FH heute</h2>
        <Link href="/fh" className="text-xs text-muted-foreground hover:text-primary">
          Alles zur FH <ArrowRight className="inline h-3 w-3" />
        </Link>
      </div>
      <BriefingBody data={q.data} />
      {next.length > 0 && (
        <div className="border-t border-border pt-4">
          <p className="mb-3 text-xs uppercase tracking-wide text-muted-foreground">Nächste Abgaben</p>
          <DeadlineList items={next} />
        </div>
      )}
    </section>
  );
}
