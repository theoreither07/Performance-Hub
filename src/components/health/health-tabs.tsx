"use client";

import * as React from "react";
import Link from "next/link";
import { Activity, Calendar, TrendingUp, User } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { haptics } from "@/lib/ui/haptics";

/** Tabs innerhalb von /health. Trends sind seit 2026-12 Teil von /health/leistung. */
export type HealthTab = "heute" | "plan" | "profil";

export const HEALTH_TABS: { id: HealthTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "heute", label: "Heute", icon: Activity },
  { id: "plan", label: "Plan", icon: Calendar },
  { id: "profil", label: "Profil", icon: User },
];

interface HealthTabsProps {
  active: HealthTab | "leistung";
  onChange?: (tab: HealthTab) => void;
}

const tabClass = (isActive: boolean) =>
  cn(
    "relative flex shrink-0 items-center gap-1.5 px-3 py-2 text-sm transition-colors",
    isActive ? "text-foreground font-semibold" : "text-muted-foreground hover:text-foreground",
  );

const Underline = () => <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-primary" />;

/**
 * Tab-Leiste fuer den Health-Bereich, auf allen Groessen oben im Inhalt.
 * (Frueher lag sie mobil als feste Leiste ganz unten — genau unter der
 * Haupt-Navigation, die darueber liegt; Trends/Plan/Profil waren so am Handy
 * nicht erreichbar.) "Leistung" ist ein Link auf /health/leistung.
 */
export function HealthTabsBar({ active, onChange }: HealthTabsProps) {
  const handleChange = (tab: HealthTab) => {
    if (tab === active) return;
    haptics.tap();
    // View Transitions API — Browser-native smooth crossfade
    type WithViewTransition = Document & { startViewTransition?: (cb: () => void) => unknown };
    const doc = document as WithViewTransition;
    if (typeof doc.startViewTransition === "function") {
      doc.startViewTransition(() => onChange?.(tab));
    } else {
      onChange?.(tab);
    }
  };

  return (
    <nav className="-mt-2 flex items-center gap-1 overflow-x-auto border-b border-border/40" aria-label="Health-Bereiche">
      {HEALTH_TABS.map((t) => {
        const Icon = t.icon;
        const isActive = active === t.id;
        const inner = (
          <>
            <Icon className="h-4 w-4" />
            {t.label}
            {isActive && <Underline />}
          </>
        );
        // Ohne onChange (z. B. auf /health/leistung) sind die Tabs Links zurueck nach /health
        return onChange ? (
          <button
            key={t.id}
            type="button"
            onClick={() => handleChange(t.id)}
            className={tabClass(isActive)}
            aria-current={isActive ? "page" : undefined}
          >
            {inner}
          </button>
        ) : (
          <Link key={t.id} href={t.id === "heute" ? "/health" : `/health?tab=${t.id}`} className={tabClass(isActive)}>
            {inner}
          </Link>
        );
      })}
      <Link
        href="/health/leistung"
        className={tabClass(active === "leistung")}
        aria-current={active === "leistung" ? "page" : undefined}
      >
        <TrendingUp className="h-4 w-4" />
        Leistung
        {active === "leistung" && <Underline />}
      </Link>
    </nav>
  );
}
