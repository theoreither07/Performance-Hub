"use client";

import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { haptics } from "@/lib/ui/haptics";
import { useToast } from "@/components/ui/toast";

/** "vor 40 Min", "vor 3 Std", "vor 2 Tagen" */
function ago(iso: string | null): { text: string; hours: number } | null {
  if (!iso) return null;
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  const hours = min / 60;
  if (min < 60) return { text: `vor ${min} Min`, hours };
  if (min < 48 * 60) return { text: `vor ${Math.round(hours)} Std`, hours };
  return { text: `vor ${Math.round(hours / 24)} Tagen`, hours };
}

/**
 * Sticky Neu-laden-Button — bottom-right, ueber der Tab-Bar.
 * Laedt alle Health-Daten frisch aus der DB und sagt ehrlich, wann Garmin/MFP
 * zuletzt synchronisiert haben (die Syncs laufen per Task Scheduler am PC).
 */
export function SyncFab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [showCheck, setShowCheck] = React.useState(false);

  const sync = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/sync/refresh-all", { method: "POST" });
      if (!res.ok) throw new Error("sync failed");
      return res.json() as Promise<{ lastGarmin: string | null; lastMfp: string | null }>;
    },
    onSuccess: (data) => {
      if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "purge-health-cache" });
      }
      // Alles unter health/coach/nutrition neu holen
      void qc.invalidateQueries();

      const g = ago(data.lastGarmin);
      const m = ago(data.lastMfp);
      const detail = [
        `Garmin: ${g?.text ?? "noch nie"}`,
        `MFP: ${m?.text ?? "noch nie"}`,
      ].join(" · ");
      // Garmin laeuft stuendlich: deutlich aelter heisst, der PC war aus oder der Sync haengt
      if (!g || g.hours > 3) {
        haptics.warn();
        toast.error("Garmin-Daten sind alt", `${detail}. Der Sync läuft nur, wenn dein PC an ist.`);
      } else {
        haptics.success();
        toast.success("Daten neu geladen", detail);
        setShowCheck(true);
        setTimeout(() => setShowCheck(false), 1500);
      }
    },
    onError: () => {
      haptics.warn();
      toast.error("Neu laden fehlgeschlagen", "Versuch's gleich nochmal.");
    },
  });

  return (
    <button
      type="button"
      onClick={() => sync.mutate()}
      disabled={sync.isPending}
      aria-label="Daten neu laden"
      title="Daten neu laden und Sync-Stand anzeigen"
      className={cn(
        "fixed z-30",
        // ueber dem Coach-Chat-Button (der sitzt mobil bei +72px)
        "right-4 bottom-[calc(env(safe-area-inset-bottom)+132px)]",
        "lg:bottom-24 lg:right-5",
        "h-14 w-14 rounded-full shadow-lg shadow-primary/20",
        "bg-primary text-primary-foreground",
        "flex items-center justify-center",
        "transition-all duration-200 active:scale-90",
        "hover:shadow-xl hover:shadow-primary/30",
        "disabled:opacity-90",
      )}
    >
      {showCheck ? (
        <Check className="h-6 w-6 animate-fade-slide-in" />
      ) : (
        <RefreshCw className={cn("h-6 w-6", sync.isPending && "animate-spin")} />
      )}
    </button>
  );
}
