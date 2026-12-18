"use client";

/**
 * Tagesbriefing ganz oben auf der Startseite: Begruessung + was heute ansteht.
 *
 * Grundsatz: NUR echte Daten, nichts geschaetzt oder ergaenzt. Jeder Satz
 * erscheint nur, wenn seine Quelle Daten liefert; fehlt etwas, faellt der Satz
 * weg (keine Platzhalter, keine Vermutungen). Quellen:
 *  - FH-Briefing (Claude, Artifact "Startnummer & Semester") — wortgetreu, gekennzeichnet
 *  - Google-Kalender heute (/api/calendar/today)
 *  - FH-Fristen (/api/fh), Sportdaten/Rennen (/api/fh sport)
 *  - To-Dos (lokal, Dexie), Garmin-Erholung (/api/health/score), Wetter (/api/weather)
 */
import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useLiveQuery } from "dexie-react-hooks";
import { differenceInCalendarDays, endOfDay, format, parseISO, startOfDay, startOfWeek } from "date-fns";
import { de } from "@/lib/i18n/date-locale";
import { ArrowRight, CalendarDays, Dumbbell, GraduationCap } from "lucide-react";
import { db } from "@/lib/db/dexie";
import { cn } from "@/lib/utils/cn";
import { useFh, upcoming } from "@/components/fh/fh-views";
import type { CalendarEvent, WeatherCurrent, WeatherDay } from "@/types/domain";

function greeting(hour: number) {
  if (hour < 5) return "Gute Nacht";
  if (hour < 11) return "Guten Morgen";
  if (hour < 14) return "Mahlzeit";
  if (hour < 18) return "Guten Tag";
  if (hour < 22) return "Guten Abend";
  return "Gute Nacht";
}

interface PlanSlots {
  days?: Array<{
    date: string;
    dayFocus?: string;
    coachNote?: string;
    sessions: Array<{
      title: string;
      cardio?: { distanceKm?: number; durationMin?: number; zone?: string };
      exercises?: Array<{ name: string; sets: number; reps: string }>;
    }>;
  }>;
}

type Recovery = "green" | "yellow" | "red" | "unknown";
interface ScoreResponse {
  days: { recovery: Recovery; suggestion: { headline: string } }[];
}

const RECOVERY_TEXT: Record<Exclude<Recovery, "unknown">, string> = {
  green: "grün",
  yellow: "gelb",
  red: "rot",
};

/** "heute", "morgen", "übermorgen", "in 5 Tagen (Mi 23.12.)" */
function whenText(iso: string): string {
  const d = parseISO(iso);
  const n = differenceInCalendarDays(d, new Date());
  if (n === 0) return "heute";
  if (n === 1) return "morgen";
  if (n === 2) return "übermorgen";
  return `in ${n} Tagen (${format(d, "EEE d.M.", { locale: de })})`;
}

/** Fristen ohne Uhrzeit sind als lokale Mitternacht gespeichert — dann keine Uhrzeit anzeigen */
function hasTime(iso: string) {
  return format(parseISO(iso), "HH:mm") !== "00:00";
}

function itemText(it: string | { text?: string; lead?: string }) {
  return typeof it === "string" ? { lead: null as string | null, text: it } : { lead: it.lead ?? null, text: it.text ?? "" };
}

export function MorningBriefing() {
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const todayKey = format(now, "yyyy-MM-dd");
  const name = process.env.NEXT_PUBLIC_USER_NAME?.trim();

  const fh = useFh();
  const cal = useQuery<{ events: CalendarEvent[] }>({
    queryKey: ["calendar-today"],
    queryFn: async () => {
      const res = await fetch("/api/calendar/today");
      if (!res.ok) throw new Error("calendar");
      return res.json();
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
  const weather = useQuery<{ current: WeatherCurrent; daily: WeatherDay[] }>({
    queryKey: ["weather"],
    queryFn: async () => {
      const res = await fetch("/api/weather");
      if (!res.ok) throw new Error("weather");
      return res.json();
    },
    staleTime: 10 * 60_000,
  });
  const score = useQuery<ScoreResponse>({
    queryKey: ["health-score", "widget", todayKey],
    queryFn: async () => {
      const res = await fetch("/api/health/score?days=1");
      if (!res.ok) throw new Error("score");
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  // Training heute aus dem Wochenplan (Coach) — nur was dort steht
  const mondayKey = format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd");
  const weekPlan = useQuery<{ plan: { proposedSlots: PlanSlots | null } | null }>({
    queryKey: ["week-plan-today", mondayKey],
    queryFn: async () => {
      const res = await fetch(`/api/coach/week-plan/draft?weekStart=${mondayKey}`);
      if (!res.ok) throw new Error("plan");
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  const todayPlan = weekPlan.data?.plan?.proposedSlots?.days?.find((d) => d.date === todayKey) ?? null;
  const todos = useLiveQuery(async () => {
    const all = await db.todos.toArray();
    const open = all.filter((t) => !t._deleted && t.status !== "DONE" && t.status !== "CANCELLED");
    const start = startOfDay(new Date()).getTime();
    const end = endOfDay(new Date()).getTime();
    const due = (t: (typeof open)[number]) => (t.dueDate ? new Date(t.dueDate).getTime() : null);
    return {
      today: open.filter((t) => { const d = due(t); return d !== null && d >= start && d <= end; }).length,
      overdue: open.filter((t) => { const d = due(t); return d !== null && d < start; }).length,
    };
  }, []);

  // --- FH-Briefing (nur das von heute) ---
  const briefing = fh.data?.briefingDate === todayKey ? fh.data.briefing : null;
  const bItems = briefing
    ? [
        ...(briefing.highlights ?? []).map((i) => ({ ...itemText(i), missed: false })),
        ...(briefing.missed ?? []).map((i) => ({ ...itemText(i), missed: true })),
      ]
    : [];

  // --- Termine heute ---
  // Ohne Coach-Eintraege (stehen unter "Training heute") und ohne Reclaim-Gewohnheits-Platzhalter
  const events = (cal.data?.events ?? [])
    .filter((e) => !e.coachManaged && !e.googleEventId?.startsWith("reclaim0habit"))
    .sort((a, b) => a.start.localeCompare(b.start));
  const timed = events.filter((e) => !e.allDay);
  const allDay = events.filter((e) => e.allDay);
  const ahead = timed.filter((e) => new Date(e.end) > now);
  const past = timed.length - ahead.length;

  // --- Randfakten ---
  const facts: string[] = [];
  if (todos) {
    const parts: string[] = [];
    if (todos.today > 0) parts.push(`${todos.today} ${todos.today === 1 ? "To-Do ist" : "To-Dos sind"} für heute fällig`);
    if (todos.overdue > 0) parts.push(`${todos.overdue} ${todos.overdue === 1 ? "ist" : "sind"} überfällig`);
    if (parts.length) facts.push(`${parts.join(", ")}.`);
  }
  const day0 = score.data?.days?.[0];
  if (day0 && day0.recovery !== "unknown") {
    facts.push(`Erholung laut Garmin: ${RECOVERY_TEXT[day0.recovery]}${day0.suggestion?.headline ? ` – ${day0.suggestion.headline}` : ""}.`);
  }
  const w = weather.data;
  const wToday = w?.daily?.find((d) => d.date === todayKey);
  if (w?.current) {
    let s = `Wien: jetzt ${Math.round(w.current.temperature)}° (gefühlt ${Math.round(w.current.apparentTemperature)}°)`;
    if (wToday) {
      s += `, heute ${Math.round(wToday.tempMin)}° bis ${Math.round(wToday.tempMax)}°`;
      if (wToday.precipitation >= 0.5) s += `, ${wToday.precipitation.toFixed(1).replace(".", ",")} mm Niederschlag`;
    }
    facts.push(`${s}.`);
  }
  const race = (fh.data?.sport?.races ?? [])
    .filter((r) => r.date && r.name && differenceInCalendarDays(parseISO(r.date), now) >= 0)
    .sort((a, b) => a.date!.localeCompare(b.date!))[0];
  if (race?.date && race.name) {
    const n = differenceInCalendarDays(parseISO(race.date), now);
    facts.push(`Noch ${n} ${n === 1 ? "Tag" : "Tage"} bis ${race.name} (${format(parseISO(race.date), "d.M.yyyy")}).`);
  }

  // --- Naechste FH-Fristen (7 Tage) ---
  const nextDeadlines = upcoming(fh.data?.deadlines ?? [])
    .filter((d) => d.due && differenceInCalendarDays(parseISO(d.due), now) <= 7)
    .slice(0, 3);

  return (
    <section className="animate-fade-slide-in rounded-xl border border-border bg-card p-5 sm:p-6 space-y-5" aria-labelledby="briefing-h">
      <div>
        <h1 id="briefing-h" className="text-xl sm:text-3xl font-bold tracking-tight">
          {greeting(now.getHours())}{name ? `, ${name}` : ""}.
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {format(now, "EEEE, d. MMMM", { locale: de })} — das steht heute an.
        </p>
      </div>

      {/* FH-Briefing von Claude */}
      <div className="space-y-2.5">
        {briefing ? (
          <>
            {briefing.summary && <p className="text-[15px] sm:text-base font-medium leading-snug">{briefing.summary}</p>}
            {bItems.length > 0 && (
              <ul className="space-y-1.5">
                {bItems.map((it, i) => (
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
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <GraduationCap className="h-3 w-3" /> Aus deinem FH-Briefing (Moodle, CIS, FH-Mail)
              <Link href="/fh" className="ml-1 hover:text-primary">Alles zur FH <ArrowRight className="inline h-3 w-3" /></Link>
            </p>
          </>
        ) : fh.isSuccess ? (
          <p className="text-sm text-muted-foreground">
            Das FH-Briefing für heute ist noch nicht da. Es erscheint hier, sobald Claude Moodle, CIS und
            deine FH-Mails durchgegangen ist und es ins Dashboard übertragen wurde.
          </p>
        ) : null}
      </div>

      {/* Training heute (Wochenplan des Coaches) */}
      {todayPlan && (
        <div className="border-t border-border pt-4">
          <p className="mb-2 flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
            <Dumbbell className="h-3.5 w-3.5" /> Training heute
          </p>
          {todayPlan.coachNote && (
            <p className="mb-2 rounded-md border border-primary/30 bg-primary/5 p-2.5 text-sm whitespace-pre-line"><span className="mr-1 font-semibold text-primary">Coach:</span>{todayPlan.coachNote}</p>
          )}
          {todayPlan.sessions.length === 0 ? (
            <p className="text-sm text-muted-foreground">{todayPlan.dayFocus || "Ruhetag."}</p>
          ) : (
            <ul className="space-y-2">
              {todayPlan.sessions.map((s, i) => (
                <li key={i} className="text-sm">
                  <span className="font-medium">{s.title}</span>
                  {s.cardio && (
                    <span className="text-muted-foreground">
                      {[
                        s.cardio.distanceKm ? `${s.cardio.distanceKm} km` : null,
                        s.cardio.durationMin ? `${s.cardio.durationMin} min` : null,
                        s.cardio.zone ?? null,
                      ].filter(Boolean).map((x) => ` · ${x}`).join("")}
                    </span>
                  )}
                  {s.exercises && s.exercises.length > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      {s.exercises.map((ex) => `${ex.name} ${ex.sets}×${ex.reps}`).join(" · ")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Link href="/health/wochenplan" className="mt-1.5 inline-block text-[11px] text-muted-foreground hover:text-primary">
            Zum Wochenplan <ArrowRight className="inline h-3 w-3" />
          </Link>
        </div>
      )}

      {/* Termine heute */}
      {cal.isSuccess && (
        <div className="border-t border-border pt-4">
          <p className="mb-2 flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5" /> Termine heute
          </p>
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">Heute steht nichts im Kalender.</p>
          ) : (
            <ul className="space-y-1.5">
              {allDay.map((e) => (
                <li key={e.id} className="grid grid-cols-[64px_1fr] gap-3 text-sm">
                  <span className="font-data text-muted-foreground">ganztags</span>
                  <span className="font-medium">{e.title}</span>
                </li>
              ))}
              {ahead.map((e) => (
                <li key={e.id} className="grid grid-cols-[64px_1fr] gap-3 text-sm">
                  <span className="font-data text-muted-foreground">{format(new Date(e.start), "HH:mm")}</span>
                  <span>
                    <span className="font-medium">{e.title}</span>
                    {e.location && <span className="text-muted-foreground"> · {e.location}</span>}
                  </span>
                </li>
              ))}
              {past > 0 && (
                <li className="text-xs text-muted-foreground">
                  {past} {past === 1 ? "Termin ist" : "Termine sind"} heute schon vorbei.
                </li>
              )}
            </ul>
          )}
        </div>
      )}

      {/* Naechste FH-Fristen */}
      {nextDeadlines.length > 0 && (
        <div className="border-t border-border pt-4">
          <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Nächste FH-Fristen</p>
          <ul className="space-y-1.5">
            {nextDeadlines.map((d) => (
              <li key={d.id} className="text-sm">
                <span className="font-medium">{d.title}</span>
                <span className="text-muted-foreground">
                  {" "}— {whenText(d.due!)}
                  {hasTime(d.due!) ? `, ${format(parseISO(d.due!), "HH:mm")}` : ""}
                  {d.graded === true ? " · zählt zur Note" : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Randfakten */}
      {facts.length > 0 && (
        <div className="border-t border-border pt-4">
          <ul className="space-y-1 text-sm text-muted-foreground">
            {facts.map((f, i) => <li key={i}>{f}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
