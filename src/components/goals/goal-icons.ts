import {
  Target,
  GraduationCap,
  Briefcase,
  Plane,
  Mountain,
  Trophy,
  Heart,
  Dumbbell,
  BookOpen,
  Home,
  Rocket,
  Wallet,
  Globe,
  Music,
  Bike,
  Footprints,
  Languages,
  Users,
  CalendarCheck,
  FileText,
  type LucideIcon,
} from "lucide-react";
import type { GoalNode } from "@/lib/goals/progress";

export const GOAL_ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  target: { icon: Target, label: "Ziel" },
  graduation: { icon: GraduationCap, label: "Studium" },
  briefcase: { icon: Briefcase, label: "Job" },
  plane: { icon: Plane, label: "Reise" },
  globe: { icon: Globe, label: "Ausland" },
  languages: { icon: Languages, label: "Sprache" },
  mountain: { icon: Mountain, label: "Herausforderung" },
  trophy: { icon: Trophy, label: "Wettkampf" },
  footprints: { icon: Footprints, label: "Laufen" },
  bike: { icon: Bike, label: "Rad" },
  dumbbell: { icon: Dumbbell, label: "Kraft" },
  heart: { icon: Heart, label: "Gesundheit" },
  book: { icon: BookOpen, label: "Lernen" },
  rocket: { icon: Rocket, label: "Projekt" },
  wallet: { icon: Wallet, label: "Finanzen" },
  home: { icon: Home, label: "Zuhause" },
  users: { icon: Users, label: "Menschen" },
  music: { icon: Music, label: "Musik" },
  "calendar-check": { icon: CalendarCheck, label: "Termine" },
  "file-text": { icon: FileText, label: "Abgabe" },
};

export function goalIcon(name: string | null | undefined): LucideIcon {
  return (name && GOAL_ICONS[name]?.icon) || Target;
}

/** Farbe eines Ziels: eigene Farbe, sonst die des Lebensbereichs. */
export const AREA_COLOR: Record<GoalNode["area"], string> = {
  PRIVATE: "#3b82c4",
  FH: "#7c6bd6",
  BUSINESS: "#4f8f6f",
};

export const GOAL_COLORS = ["#4f8f6f", "#3b82c4", "#7c6bd6", "#c98a2b", "#d0644f", "#3a9bb0", "#b05f97"];

export function goalColor(g: Pick<GoalNode, "color" | "area">): string {
  return g.color || AREA_COLOR[g.area];
}
