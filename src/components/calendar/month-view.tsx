"use client";

import * as React from "react";
import { Card, CardContent } from "@/components/ui/card";
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  isToday,
} from "date-fns";
import { de } from "@/lib/i18n/date-locale";
import { Sun } from "lucide-react";
import type { CalendarEvent } from "@/types/domain";
import { CATEGORY_META, CATEGORY_ORDER, categoryOf } from "@/lib/calendar/categories";
import { cn } from "@/lib/utils/cn";

const weekdays = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export function MonthView({ events, anchor }: { events: CalendarEvent[]; anchor: Date }) {
  const monthStart = startOfMonth(anchor);
  const monthEnd = endOfMonth(anchor);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

  const [selectedDay, setSelectedDay] = React.useState<Date | null>(null);

  const byDay: Record<string, CalendarEvent[]> = {};
  for (const ev of events) {
    const key = format(new Date(ev.start), "yyyy-MM-dd");
    (byDay[key] = byDay[key] ?? []).push(ev);
  }
  for (const k of Object.keys(byDay)) {
    byDay[k].sort((a, b) => Number(b.allDay) - Number(a.allDay) || new Date(a.start).getTime() - new Date(b.start).getTime());
  }

  const selectedEvents = selectedDay ? byDay[format(selectedDay, "yyyy-MM-dd")] ?? [] : [];
  const MAX_CHIPS = 3;

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="p-2 sm:p-3">
          <div className="grid grid-cols-7 gap-1">
            {weekdays.map((wd) => (
              <div key={wd} className="text-[10px] uppercase tracking-wider text-muted-foreground text-center pb-1.5">
                {wd}
              </div>
            ))}
            {days.map((day) => {
              const key = format(day, "yyyy-MM-dd");
              const dayEvents = byDay[key] ?? [];
              const inMonth = isSameMonth(day, anchor);
              const today = isToday(day);
              const selected = selectedDay && isSameDay(selectedDay, day);
              const shown = dayEvents.slice(0, MAX_CHIPS);
              const extra = dayEvents.length - shown.length;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  className={cn(
                    "min-h-[76px] sm:min-h-[96px] rounded-md p-1 text-left transition-colors flex flex-col gap-1 border",
                    inMonth ? "border-border/40" : "border-transparent opacity-40",
                    today && "ring-1 ring-primary border-primary/40",
                    selected ? "bg-primary/10" : "hover:bg-accent/30",
                  )}
                >
                  <span className={cn("text-xs tabular-nums px-0.5", today && "font-bold text-primary")}>
                    {format(day, "d")}
                  </span>
                  <div className="flex-1 space-y-0.5 overflow-hidden">
                    {shown.map((ev) => {
                      const meta = CATEGORY_META[categoryOf(ev)];
                      return (
                        <div
                          key={ev.id}
                          className={cn("flex items-center gap-1 rounded px-1 py-0.5 text-[9px] leading-tight border truncate", meta.chip)}
                          title={`${ev.allDay ? "" : format(new Date(ev.start), "HH:mm") + " "}${ev.title}`}
                        >
                          {ev.allDay
                            ? <Sun className="h-2 w-2 shrink-0" />
                            : <span className="tabular-nums opacity-70 shrink-0">{format(new Date(ev.start), "HH:mm")}</span>}
                          <span className="truncate">{ev.title}</span>
                        </div>
                      );
                    })}
                    {extra > 0 && (
                      <div className="text-[9px] text-muted-foreground px-1">+{extra} mehr</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Legende */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1">
        {CATEGORY_ORDER.map((c) => (
          <div key={c} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className={cn("h-2.5 w-2.5 rounded-full", CATEGORY_META[c].dot)} />
            {CATEGORY_META[c].label}
          </div>
        ))}
      </div>

      {selectedDay && (
        <Card>
          <CardContent className="py-4 space-y-2">
            <p className="text-sm font-medium">{format(selectedDay, "EEEE, d. MMMM", { locale: de })}</p>
            {selectedEvents.length === 0 && <p className="text-sm text-muted-foreground">Keine Termine.</p>}
            {selectedEvents.map((ev) => {
              const meta = CATEGORY_META[categoryOf(ev)];
              return (
                <div key={ev.id} className="flex items-start gap-3 py-1">
                  <div className="w-14 text-xs text-muted-foreground pt-0.5 tabular-nums">
                    {ev.allDay ? "Ganzt." : format(new Date(ev.start), "HH:mm")}
                  </div>
                  <span className={cn("mt-1 h-2.5 w-2.5 rounded-full shrink-0", meta.dot)} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{ev.title}</p>
                    {ev.location && <p className="text-xs text-muted-foreground truncate">{ev.location}</p>}
                  </div>
                  <span className="text-[10px] text-muted-foreground">{meta.label}</span>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
