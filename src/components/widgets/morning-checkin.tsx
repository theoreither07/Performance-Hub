"use client";

/**
 * Morgen-Check-in (Startseite): Gewicht + subjektiver Schlaf, Stimmung, Energie.
 * Schreibt in die bestehenden Tabellen (BodyWeightEntry, DailyJournal) — der
 * Coach und die Health-Seiten sehen die Werte also automatisch.
 * Nach dem Speichern klappt die Karte zu einer Zeile zusammen.
 */
import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { de } from "date-fns/locale";
import { Check, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils/cn";

interface JournalEntry {
  sleepQuality: number | null;
  mood: number | null;
  energy: number | null;
}
interface WeightEntry { date: string; weightKg: number }

const SCALES = [
  { key: "sleepQuality", label: "Schlaf", low: "schlecht", high: "erholt" },
  { key: "mood", label: "Stimmung", low: "mies", high: "super" },
  { key: "energy", label: "Energie", low: "leer", high: "voll" },
] as const;
type ScaleKey = (typeof SCALES)[number]["key"];

function Scale({
  label, low, high, value, onChange,
}: { label: string; low: string; high: string; value: number | null; onChange: (v: number) => void }) {
  return (
    <fieldset className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <legend className="text-sm font-medium">{label}</legend>
        <span className="font-data text-sm text-muted-foreground">{value ? `${value}/10` : "–"}</span>
      </div>
      <div className="grid grid-cols-10 gap-1" role="radiogroup" aria-label={label}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
          const active = value !== null && n <= value;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={`${label} ${n} von 10`}
              onClick={() => onChange(n)}
              className={cn(
                "h-8 rounded-md text-xs font-data transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              )}
            >
              {n}
            </button>
          );
        })}
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </fieldset>
  );
}

export function MorningCheckIn() {
  const qc = useQueryClient();
  const toast = useToast();
  const today = format(new Date(), "yyyy-MM-dd");

  const journalQ = useQuery<{ entry: JournalEntry | null }>({
    queryKey: ["journal", today],
    queryFn: async () => {
      const r = await fetch(`/api/journal?date=${today}`);
      if (!r.ok) throw new Error("journal");
      return r.json();
    },
  });
  const weightQ = useQuery<{ entries: WeightEntry[] }>({
    queryKey: ["body-weight"],
    queryFn: async () => {
      const r = await fetch("/api/health/weight");
      if (!r.ok) throw new Error("weight");
      return r.json();
    },
  });

  const entries = weightQ.data?.entries ?? [];
  const todayWeight = entries.find((e) => e.date === today)?.weightKg ?? null;
  const lastWeight = [...entries].reverse().find((e) => e.date !== today)?.weightKg ?? null;
  const journal = journalQ.data?.entry ?? null;

  const [weight, setWeight] = React.useState("");
  const [vals, setVals] = React.useState<Record<ScaleKey, number | null>>({
    sleepQuality: null, mood: null, energy: null,
  });
  const [editing, setEditing] = React.useState(false);

  // Formular einmal mit den gespeicherten Werten fuellen
  const loaded = journalQ.isSuccess && weightQ.isSuccess;
  const filled = React.useRef(false);
  React.useEffect(() => {
    if (!loaded || filled.current) return;
    filled.current = true;
    if (todayWeight !== null) setWeight(String(todayWeight).replace(".", ","));
    setVals({
      sleepQuality: journal?.sleepQuality ?? null,
      mood: journal?.mood ?? null,
      energy: journal?.energy ?? null,
    });
  }, [loaded, todayWeight, journal]);

  const done =
    todayWeight !== null &&
    journal?.sleepQuality != null && journal?.mood != null && journal?.energy != null;

  const save = useMutation({
    mutationFn: async () => {
      const kg = weight.trim() ? Number(weight.replace(",", ".")) : null;
      if (kg !== null && (!Number.isFinite(kg) || kg < 30 || kg > 250)) {
        throw new Error("Gewicht bitte als Zahl zwischen 30 und 250 kg eingeben.");
      }
      const jobs: Promise<Response>[] = [
        fetch("/api/journal", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ date: today, ...vals }),
        }),
      ];
      if (kg !== null) {
        jobs.push(fetch("/api/health/weight", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ date: today, weightKg: kg }),
        }));
      }
      const res = await Promise.all(jobs);
      if (res.some((r) => !r.ok)) throw new Error("Speichern hat nicht geklappt.");
    },
    onSuccess: () => {
      setEditing(false);
      qc.invalidateQueries({ queryKey: ["journal"] });
      qc.invalidateQueries({ queryKey: ["body-weight"] });
      qc.invalidateQueries({ queryKey: ["health-score"] });
    },
    onError: (e: Error) => toast.error("Nicht gespeichert", e.message),
  });

  const dateLabel = format(new Date(), "EEEE, d. MMMM", { locale: de });

  if (!loaded) {
    return <div className="h-24 rounded-xl border border-border bg-card animate-pulse" aria-hidden />;
  }

  if (done && !editing) {
    return (
      <section className="rounded-xl border border-border bg-card px-5 py-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        <span className="inline-flex items-center gap-2 text-sm font-medium">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-primary text-primary-foreground">
            <Check className="h-3.5 w-3.5" />
          </span>
          Check-in erledigt
        </span>
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Gewicht</dt><dd className="font-data">{String(todayWeight).replace(".", ",")} kg</dd></div>
          {SCALES.map((s) => (
            <div key={s.key} className="flex gap-1.5">
              <dt className="text-muted-foreground">{s.label}</dt>
              <dd className="font-data">{journal?.[s.key]}/10</dd>
            </div>
          ))}
        </dl>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setEditing(true)}>
          <Pencil className="h-3.5 w-3.5 mr-1.5" /> Ändern
        </Button>
      </section>
    );
  }

  return (
    <section aria-labelledby="checkin-h" className="rounded-xl border border-border bg-card p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="checkin-h" className="text-lg font-semibold">Morgen-Check-in</h2>
        <span className="text-sm text-muted-foreground capitalize">{dateLabel}</span>
      </div>

      <form
        className="grid gap-5 md:grid-cols-[180px_1fr_1fr_1fr]"
        onSubmit={(e) => { e.preventDefault(); save.mutate(); }}
      >
        <label className="space-y-1.5 block">
          <span className="text-sm font-medium">Gewicht</span>
          <div className="flex items-center rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
            <input
              inputMode="decimal"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              placeholder={lastWeight ? String(lastWeight).replace(".", ",") : "z. B. 78,4"}
              className="w-full bg-transparent px-3 h-10 font-data text-base outline-none"
              aria-label="Gewicht in Kilogramm"
            />
            <span className="pr-3 text-sm text-muted-foreground">kg</span>
          </div>
          {lastWeight !== null && (
            <span className="text-[11px] text-muted-foreground">zuletzt {String(lastWeight).replace(".", ",")} kg</span>
          )}
        </label>

        {SCALES.map((s) => (
          <Scale
            key={s.key}
            label={s.label}
            low={s.low}
            high={s.high}
            value={vals[s.key]}
            onChange={(v) => setVals((p) => ({ ...p, [s.key]: v }))}
          />
        ))}

        <div className="md:col-span-4 flex justify-end gap-2">
          {editing && (
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Abbrechen</Button>
          )}
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Speichert …" : "Speichern"}
          </Button>
        </div>
      </form>
    </section>
  );
}
