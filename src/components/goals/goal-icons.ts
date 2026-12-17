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
};

export function goalIcon(name: string | null | undefined): LucideIcon {
  return (name && GOAL_ICONS[name]?.icon) || Target;
}

/** Farbe eines Ziels: eigene Farbe, sonst die des Lebensbereichs. */
export const AREA_COLOR: Record<GoalNode["area"], string> = {
  PRIVATE: "#60A5FA",
  FH: "#A78BFA",
  BUSINESS: "#8EC9AB",
};

export const GOAL_COLORS = ["#8EC9AB", "#60A5FA", "#A78BFA", "#F2B66D", "#EE8C7A", "#7CC6D6", "#D9A0C8"];

export function goalColor(g: Pick<GoalNode, "color" | "area">): string {
  return g.color || AREA_COLOR[g.area];
}
