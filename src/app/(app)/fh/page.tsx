"use client";

import { BriefingBody, DeadlineList, ScheduleList, SyncStamp, upcoming, useFh } from "@/components/fh/fh-views";
import { FhCalendarCard } from "@/components/fh/fh-calendar-card";

function Panel({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-3.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export default function FhPage() {
  const q = useFh();

  if (q.isLoading) {
    return <div className="h-64 rounded-xl border border-border bg-card animate-pulse" aria-hidden />;
  }
  const data = q.data;
  if (!data || !data.updatedAt) {
    return (
      <div className="max-w-xl space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">FH</h1>
        <p className="text-sm text-muted-foreground">
          Noch keine FH-Daten da. Sie kommen automatisch aus deinem Claude-Morgenbriefing
          („Startnummer &amp; Semester“), sobald es das nächste Mal läuft.
        </p>
      </div>
    );
  }

  const next = upcoming(data.deadlines);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">FH</h1>
        <SyncStamp data={data} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr] items-start">
        <div className="space-y-6">
          <Panel title="Heute">
            <BriefingBody data={data} />
          </Panel>
          <Panel title="Anstehende Abgaben" aside={<span className="text-xs text-muted-foreground">{next.length} offen</span>}>
            <DeadlineList items={next} />
          </Panel>
        </div>
        <div className="space-y-6">
          <FhCalendarCard />
          <Panel title="Stundenplan" aside={<span className="text-xs text-muted-foreground">aus CIS</span>}>
            <ScheduleList days={data.schedule} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
