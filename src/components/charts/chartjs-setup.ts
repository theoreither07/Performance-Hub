/**
 * Zentrale Chart.js-Registrierung + Defaults fuer die Leistungsstatistiken.
 *
 * Farben kommen aus chart-theme.ts (gegen die dunkle Card-Surface #1a1a1a
 * validiert, siehe Kommentar dort). Einmal importieren, dann react-chartjs-2
 * Komponenten nutzen. Kein Time-Scale-Adapter noetig: X-Achsen sind Category-
 * Achsen mit vorformatierten Labels.
 */
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  // Controller MUESSEN explizit registriert werden — react-chartjs-2 registriert
  // nichts selbst. Ohne BarController/LineController wirft Chart.js zur Laufzeit
  // '"bar" is not a registered controller' und die Seite crasht in die Error-Boundary.
  BarController,
  LineController,
  Tooltip,
  Legend,
  Filler,
} from "chart.js";
import { CHART_GRIDLINE, CHART_AXIS } from "./chart-theme";

ChartJS.register(
  CategoryScale, LinearScale,
  BarElement, PointElement, LineElement,
  BarController, LineController,
  Tooltip, Legend, Filler,
);

ChartJS.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", sans-serif';
ChartJS.defaults.font.size = 11;
ChartJS.defaults.color = CHART_AXIS;
ChartJS.defaults.borderColor = CHART_GRIDLINE;

/** Serien-Farben der Leistungsseite (Dark-Palette, validiert 2026-07-07). */
export const PERF_COLORS = {
  ctl: "#3987e5",   // Fitness — Slot 1 blau
  atl: "#e66767",   // Ermuedung — Slot 6 rot
  tsb: "#c98500",   // Form — Slot 3 gelb
  loadBar: "#3f3f3c", // Tages-Load: Kontext, de-emphasis Gray
  /** Ordinale Zonen-Ramp Z1→Z5 (eine Huelle, hell→dunkel; --ordinal validiert). */
  zones: ["#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95"],
  surface: "#1a1a1a",
} as const;

/** Gemeinsame Optionen: recessive Grid/Achsen, Crosshair-Tooltip, keine Punkt-Marker. */
export const PERF_BASE_OPTIONS = {
  responsive: true,
  maintainAspectRatio: false,
  animation: { duration: 300 },
  interaction: { mode: "index" as const, intersect: false },
  plugins: {
    legend: {
      position: "bottom" as const,
      labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, padding: 16 },
    },
    tooltip: {
      backgroundColor: "#242423",
      borderColor: "rgba(255,255,255,0.10)",
      borderWidth: 1,
      titleColor: "#ffffff",
      bodyColor: "#c3c2b7",
      padding: 10,
      boxPadding: 4,
      usePointStyle: true,
    },
  },
  scales: {
    x: {
      grid: { display: false },
      ticks: { maxTicksLimit: 8, maxRotation: 0, autoSkip: true },
    },
    y: {
      grid: { color: CHART_GRIDLINE },
      border: { display: false },
      ticks: { maxTicksLimit: 6 },
    },
  },
} as const;
