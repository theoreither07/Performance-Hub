#!/usr/bin/env node
/**
 * Personal Dashboard — MCP Server
 *
 * Stellt Tools fuer Claude Desktop bereit, die Todos/Projekte/Kalender/Health
 * lesen und schreiben.
 *
 * Erwartet die Env-Vars:
 *   DASHBOARD_URL = https://your-dashboard.example.com  (oder http://localhost:3000 lokal)
 *   DASHBOARD_MCP_TOKEN = das in der Dashboard-Env gesetzte MCP_API_TOKEN
 *
 * Konfiguration in Claude Desktop ~/Library/Application Support/Claude/claude_desktop_config.json:
 *
 * {
 *   "mcpServers": {
 *     "dashboard": {
 *       "command": "node",
 *       "args": ["/path/to/mcp-server/dist/index.js"],
 *       "env": {
 *         "DASHBOARD_URL": "https://your-dashboard.example.com",
 *         "DASHBOARD_MCP_TOKEN": "..."
 *       }
 *     }
 *   }
 * }
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const BASE_URL = process.env.DASHBOARD_URL ?? "http://localhost:3000";
const TOKEN = process.env.DASHBOARD_MCP_TOKEN ?? "";

if (!TOKEN) {
  console.error("DASHBOARD_MCP_TOKEN ist nicht gesetzt — Server wird nicht starten");
  process.exit(1);
}

async function api(method: string, path: string, body?: unknown): Promise<unknown> {
  const res = await fetch(BASE_URL + path, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

const server = new Server(
  {
    name: "dashboard",
    version: "0.1.0",
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

const TOOLS = [
  {
    name: "list_todos",
    description: "Listet ToDos. status: 'open' (offen+wartet+in_progress, Default), 'done', 'all'. area optional: PRIVATE|FH|BUSINESS.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["open", "done", "all"] },
        area: { type: "string", enum: ["PRIVATE", "FH", "BUSINESS"] },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
    },
  },
  {
    name: "create_todo",
    description: "Legt ein neues ToDo an. Mindestens title und area noetig.",
    inputSchema: {
      type: "object",
      required: ["title", "area"],
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        area: { type: "string", enum: ["PRIVATE", "FH", "BUSINESS"] },
        priority: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "URGENT"] },
        status: { type: "string", enum: ["TODO", "IN_PROGRESS", "WAITING", "DONE"] },
        dueDate: { type: "string", description: "ISO datetime, z.B. 2026-05-16T18:00:00" },
        estimatedMinutes: { type: "integer", minimum: 1 },
        projectId: { type: "string" },
      },
    },
  },
  {
    name: "update_todo",
    description: "Aktualisiert ein bestehendes ToDo (mark as done, change project, etc.).",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        area: { type: "string", enum: ["PRIVATE", "FH", "BUSINESS"] },
        priority: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "URGENT"] },
        status: { type: "string", enum: ["TODO", "IN_PROGRESS", "WAITING", "DONE", "CANCELLED"] },
        dueDate: { type: ["string", "null"] },
        estimatedMinutes: { type: ["integer", "null"], minimum: 1 },
        projectId: { type: ["string", "null"] },
      },
    },
  },
  {
    name: "list_projects",
    description: "Listet alle Projekte mit Kontaktdaten und Anzahl Tasks.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "create_project",
    description: "Legt ein neues Projekt an.",
    inputSchema: {
      type: "object",
      required: ["name", "area"],
      properties: {
        name: { type: "string" },
        area: { type: "string", enum: ["PRIVATE", "FH", "BUSINESS"] },
        description: { type: "string" },
        contactName: { type: "string" },
        contactEmail: { type: "string" },
        contactPhone: { type: "string" },
        color: { type: "string", description: "Hex color z.B. #AAFF00" },
      },
    },
  },
  {
    name: "get_calendar",
    description: "Termine ab heute, default 1 Tag (heute), max 31 Tage. Enthaelt Privat+Business.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 1, maximum: 31 },
      },
    },
  },
  {
    name: "create_calendar_event",
    description: "Traegt einen Termin in den privaten Google-Kalender ein. Zeit ENTWEDER ueber date+start(+durationMin) ODER ueber startISO+endISO angeben. category bestimmt die Farbe: training (gruen), private (blau), work (orange), other (violett). Default-Dauer 60 min, Default-Kategorie private.",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: { type: "string", description: "Titel des Termins" },
        date: { type: "string", description: "yyyy-MM-dd — zusammen mit start benutzen" },
        start: { type: "string", description: "HH:mm Startzeit — zusammen mit date benutzen" },
        durationMin: { type: "integer", minimum: 5, maximum: 1440, description: "Dauer in Minuten, default 60" },
        startISO: { type: "string", description: "Alternativ zu date/start: ISO-Startzeit, z.B. 2026-07-10T14:00:00" },
        endISO: { type: "string", description: "Alternativ: ISO-Endzeit" },
        category: { type: "string", enum: ["training", "private", "work", "other"] },
        location: { type: "string", description: "Ort (optional)" },
        description: { type: "string", description: "Notiz/Beschreibung (optional)" },
      },
    },
  },
  {
    name: "get_health",
    description: "Gibt Health-Metrik-Summary der letzten N Tage (default 14): latest + 7-Tage-Average pro Kategorie (HRV, Schlaf, Body Battery, etc.) plus volle Zeitreihe.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 1, maximum: 180 },
      },
    },
  },
  {
    name: "get_mail",
    description: "Liest Mails aus den verbundenen Gmail-Konten. account=PRIVATE|BUSINESS oder beide. query ist eine Gmail-Search-Query (default 'is:unread in:inbox'; Beispiele: 'is:starred', 'from:max@x.de', 'after:2026/05/01', 'subject:rechnung'). summary=true gibt nur Ungelesen-Counts.",
    inputSchema: {
      type: "object",
      properties: {
        account: { type: "string", enum: ["PRIVATE", "BUSINESS"] },
        query: { type: "string" },
        max: { type: "integer", minimum: 1, maximum: 50 },
        summary: { type: "boolean" },
      },
    },
  },
  {
    name: "list_habits",
    description: "Listet alle aktiven Habits mit doneToday-Flag, aktuellem Streak und Completion-Rate der letzten 30 Tage.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "create_habit",
    description: "Legt einen neuen Habit an (Routine, die du regelmaessig machen willst).",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        color: { type: "string", description: "Hex z.B. #AAFF00" },
        targetPerWeek: { type: "integer", minimum: 1, maximum: 7 },
      },
    },
  },
  {
    name: "check_habit",
    description: "Markiert einen Habit fuer ein Datum als erledigt (done:true) oder unerledigt (done:false). Default-Datum: heute.",
    inputSchema: {
      type: "object",
      required: ["id", "done"],
      properties: {
        id: { type: "string", description: "Habit-ID" },
        done: { type: "boolean" },
        date: { type: "string", description: "ISO-Datum, default heute" },
        note: { type: "string" },
      },
    },
  },
  {
    name: "daily_briefing",
    description: "DAS Tool fuer den Daily Coach. Liefert in EINEM Call: heutige Termine (Privat+Business), offene Top-Priority Todos + ueberfaellige, Health-Highlights (HRV, Schlaf, Body Battery, Readiness, RHR, Stress, Schritte), Habits-Status heute, Wetter Wien, Tagesweisheit, ungelesene Mails-Sample. Mit days>1 erweitert auf naechste N Tage.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 1, maximum: 7, description: "Tage in die Zukunft, default 1 = nur heute" },
      },
    },
  },
  {
    name: "weekly_report",
    description: "Wochenrueckblick + naechste Woche. Was wurde erledigt (Todos), wie ist die Health-Trend-Entwicklung (last7 vs prev7), Habit-Completion-Rate, Kalenderdichte naechste Woche, Deadlines naechste 14 Tage. Ideal fuer Sonntag-Review + Wochenplanung.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_training_status",
    description: "DAS Tool fuer den KI-Trainer: Day-Score (0-100), Recovery-Status (green/yellow/red), ACWR (Acute:Chronic Workload Ratio), konkrete Trainings-Empfehlung pro Tag + Workouts der letzten 14 Tage + Journal-Eintraege (Stimmung/Energie/Soreness etc). Use this BEFORE proposing workouts.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 1, maximum: 14, description: "Anzahl Tage rueckwaerts, default 7" },
      },
    },
  },
  {
    name: "log_journal",
    description: "Speichert subjektives Tages-Feedback (Mood, Energy, Motivation, Soreness, SleepQuality, WorkoutFelt — je 1-10). Idempotent pro Tag, ueberschreibt bei gleichem Datum. Default Datum: heute.",
    inputSchema: {
      type: "object",
      properties: {
        date: { type: "string", description: "ISO-Date, default heute" },
        mood: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        energy: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        motivation: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        soreness: { type: ["integer", "null"], minimum: 1, maximum: 10, description: "10 = stark verspannt" },
        workoutFelt: { type: ["integer", "null"], minimum: 1, maximum: 10, description: "Wie sich das heutige Workout angefuehlt hat" },
        sleepQuality: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        ateWell: { type: ["boolean", "null"] },
        alcoholDrinks: { type: ["integer", "null"], minimum: 0, maximum: 30 },
        notes: { type: ["string", "null"] },
      },
    },
  },
  {
    name: "list_workouts",
    description: "Listet die Workouts der letzten N Tage (default 30). Mix aus Garmin-synced + manuell eingetragenen.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 1, maximum: 180 },
      },
    },
  },
  {
    name: "coach_review",
    description: "Tiefer Wochenend-Review fuer den KI-Coach. Liefert: Workouts der letzten N Tage (mit RPE/Feeling/Notes), Journal-Eintraege (Mood/Energy/Soreness/Sleep + Ernaehrung+Alkohol), Health-Trends current vs previous period, TrainingProfile (Ziele+Wochenplan), 30d Aggregate pro Trainings-Type. Use this fuer Sonntags-Rueckblick + Wochenplanung.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 1, maximum: 60, description: "Aktueller Review-Zeitraum (default 7)" },
        longDays: { type: "integer", minimum: 7, maximum: 180, description: "Langer Vergleichszeitraum fuer Fortschrittsanalyse (default 30)" },
      },
    },
  },
  {
    name: "list_goals",
    description: "Zielkarte lesen: alle Ziele und Etappen (Privat, FH, Beruflich) mit id, parentId, Datum, erledigt, Fortschritt sowie die Rennen, auf die der Trainingscoach hinplant (coachRaces). Vor save_goal aufrufen, um Duplikate zu vermeiden und das passende Eltern-Ziel zu finden.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "save_goal",
    description: "Ziel oder Etappe auf der Zielkarte anlegen (ohne id) oder aendern (mit id; done:true hakt ab). Unterordnen per parentId oder parentTitle (z. B. 'Gym', 'Rennen'). race:{name,date} traegt zusaetzlich ein Rennen beim Trainingscoach ein, damit der Wochenplan darauf hinarbeitet (nur bei konkretem Renndatum). REGELN: nur speichern, was der User ausdruecklich gesagt hat — keine Daten, Zeiten oder Zahlen erfinden; fehlt ein Datum, targetDate weglassen (oder kurz nachfragen); Zuordnungen nennen. Vorher die geplanten Eintraege kurz zusammenfassen und erst nach Zustimmung speichern. Nichts wird geloescht.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Nur zum Aendern eines bestehenden Ziels" },
        title: { type: "string", description: "Titel, so wie der User es formuliert hat" },
        area: { type: "string", enum: ["PRIVATE", "FH", "BUSINESS"], description: "Default PRIVATE (bei Etappen: Bereich des Eltern-Ziels)" },
        parentId: { type: ["string", "null"], description: "Eltern-Ziel (null = Hauptziel)" },
        parentTitle: { type: "string", description: "Alternative zu parentId: exakter Titel des Eltern-Ziels" },
        description: { type: ["string", "null"] },
        targetDate: { type: ["string", "null"], description: "YYYY-MM-DD, nur wenn genannt" },
        icon: { type: ["string", "null"], enum: ["target", "graduation", "briefcase", "plane", "globe", "languages", "mountain", "trophy", "footprints", "bike", "dumbbell", "heart", "book", "rocket", "wallet", "home", "users", "music", null] },
        done: { type: "boolean" },
        race: {
          type: "object",
          required: ["name", "date"],
          properties: { name: { type: "string" }, date: { type: "string", description: "YYYY-MM-DD" }, notes: { type: "string" } },
          description: "Optional: Rennen fuer den Trainingscoach (nur mit konkretem Datum)",
        },
      },
    },
  },
  {
    name: "set_coach_recommendation",
    description: "Coach-Empfehlung fuer einen oder mehrere Tage setzen. Hat Vorrang vor der automatischen Empfehlung im Dashboard (Startseite, Health, get_training_status). Pro Tag: date (YYYY-MM-DD), level (recover|easy|moderate|hard), headline (kurz, z. B. \"Test-Einheit, nicht ans Limit\"), focus (1-2 Saetze: was konkret tun), reasons (warum, mit konkreten Werten), reminders (optional). Ueberschreibt bestehende Eintraege fuer dieselben Daten.",
    inputSchema: {
      type: "object",
      required: ["days"],
      properties: {
        days: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["date", "level", "headline", "focus", "reasons"],
            properties: {
              date: { type: "string", description: "YYYY-MM-DD" },
              level: { type: "string", enum: ["recover", "easy", "moderate", "hard"] },
              headline: { type: "string" },
              focus: { type: "string" },
              reasons: { type: "array", items: { type: "string" } },
              reminders: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
    },
  },
  {
    name: "clear_coach_recommendation",
    description: "Coach-Empfehlung fuer einen Tag (oder mehrere) loeschen; danach gilt wieder die automatische Empfehlung.",
    inputSchema: { type: "object", required: ["date"], properties: { date: { type: "string", description: "YYYY-MM-DD" } } },
  },
  {
    name: "get_nutrition",
    description: "Ernaehrung: Ziel je Tag (kcal + Protein/KH/Fett) nach Trainingsplan aus eigenen Daten, Zufuhr laut MyFitnessPal, Rueckblick 14 Tage und Gewichtsprognose. Nicht getrackte Tage = unbekannt.",
    inputSchema: { type: "object", properties: { weekStart: { type: "string", description: "Montag YYYY-MM-DD (Default: aktuelle Woche)" } } },
  },
  {
    name: "get_week_plan",
    description: "Trainingscoach: liefert fuer eine Woche (Default: aktuelle) die Planungsregeln (rules, inkl. JSON-Schema des Plans), alle Fakten (facts: feste Wochenstruktur, A/B-Intensitaet, FH-Tage, Pruefungen, Krankheitsverlauf mit Einstiegsstufe, Garmin-Erholung, Training der letzten 14 Tage, Ziele) und den aktuellen Plan (currentPlan) aus dem Dashboard. Use this BEFORE discussing or changing the training plan.",
    inputSchema: {
      type: "object",
      properties: {
        weekStart: { type: "string", description: "Montag der Woche, YYYY-MM-DD (Default: aktuelle Woche)" },
      },
    },
  },
  {
    name: "update_week_plan",
    description: "Trainingscoach: speichert eine geaenderte Woche im Dashboard (Wochenplaner + 'Training heute'). plan = KOMPLETTE Woche (alle 7 Tage) im Schema aus get_week_plan.rules, ausgehend von currentPlan; nur aendern, was besprochen wurde; vergangene Tage unveraendert lassen; keine Uhrzeiten. Pro Session hard (intensive Einheit) und heavyLegs (Hypertrophie-Beintag) setzen; optional days[].coachNote = Tagesempfehlung. Das Dashboard prueft die Regeln (u. a. Hypertrophie-Beintag nie am Tag einer intensiven Einheit oder davor) und lehnt Verstoesse mit warnings ab (dann korrigieren; force nur bei bewusster Ausnahme). Nur nach Zustimmung des Users aufrufen. weekReasoning um 'Angepasst am <Datum> (Chat): ...' ergaenzen. Wird automatisch auch in den Google-Kalender uebernommen (ganztaegige [Coach]-Eintraege; nur Coach-Eintraege werden ersetzt, Termine des Users bleiben).",
    inputSchema: {
      type: "object",
      required: ["weekStart", "plan"],
      properties: {
        weekStart: { type: "string", description: "Montag der Woche, YYYY-MM-DD" },
        plan: { type: "object", description: "Komplette Woche: { weekFocus, volumeAdjustPct, weekReasoning, openQuestions, days: [7 x { date, dow, dayFocus, coachNote?, sessions: [...] }] }" },
        apply: { type: "boolean", description: "Default true (auch Google-Kalender). false = nur Dashboard" },
        force: { type: "boolean", description: "Trotz Regelhinweisen speichern (nur bewusste Ausnahme)" },
      },
    },
  },
  {
    name: "log_workout",
    description: "Manuelles Workout eintragen (z.B. wenn du etwas ohne Garmin gemacht hast). type: running|cycling|strength|yoga|swimming|hiking|rowing|other.",
    inputSchema: {
      type: "object",
      required: ["date", "type", "durationSec"],
      properties: {
        date: { type: "string", description: "ISO-Date, z.B. 2026-05-14" },
        startTime: { type: "string", description: "Optional ISO-DateTime mit Uhrzeit" },
        type: { type: "string", enum: ["running", "cycling", "strength", "yoga", "swimming", "hiking", "rowing", "other"] },
        name: { type: "string" },
        durationSec: { type: "integer", minimum: 60, description: "Dauer in Sekunden" },
        distanceM: { type: "number", description: "Distanz in Meter" },
        calories: { type: "number" },
        avgHr: { type: "number", description: "Avg HR in bpm" },
        maxHr: { type: "number" },
        notes: { type: "string" },
      },
    },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS,
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  try {
    let result: unknown;
    if (name === "list_todos") {
      const q = new URLSearchParams();
      if (args.status) q.set("status", String(args.status));
      if (args.area) q.set("area", String(args.area));
      if (args.limit) q.set("limit", String(args.limit));
      result = await api("GET", `/api/mcp/todos?${q}`);
    } else if (name === "create_todo") {
      result = await api("POST", "/api/mcp/todos", args);
    } else if (name === "update_todo") {
      const { id, ...rest } = args as { id: string; [k: string]: unknown };
      result = await api("PATCH", `/api/mcp/todos/${id}`, rest);
    } else if (name === "list_projects") {
      result = await api("GET", "/api/mcp/projects");
    } else if (name === "create_project") {
      result = await api("POST", "/api/mcp/projects", args);
    } else if (name === "get_calendar") {
      const q = new URLSearchParams();
      if (args.days) q.set("days", String(args.days));
      result = await api("GET", `/api/mcp/calendar?${q}`);
    } else if (name === "create_calendar_event") {
      result = await api("POST", "/api/mcp/calendar", args);
    } else if (name === "get_health") {
      const q = new URLSearchParams();
      if (args.days) q.set("days", String(args.days));
      result = await api("GET", `/api/mcp/health?${q}`);
    } else if (name === "get_mail") {
      const q = new URLSearchParams();
      if (args.account) q.set("account", String(args.account));
      if (args.query) q.set("query", String(args.query));
      if (args.max) q.set("max", String(args.max));
      if (args.summary) q.set("summary", "1");
      result = await api("GET", `/api/mcp/mail?${q}`);
    } else if (name === "list_habits") {
      result = await api("GET", "/api/mcp/habits");
    } else if (name === "create_habit") {
      result = await api("POST", "/api/mcp/habits", args);
    } else if (name === "check_habit") {
      const { id, ...rest } = args as { id: string; [k: string]: unknown };
      result = await api("POST", `/api/mcp/habits/${id}/check`, rest);
    } else if (name === "daily_briefing") {
      const q = new URLSearchParams();
      if (args.days) q.set("days", String(args.days));
      result = await api("GET", `/api/mcp/briefing?${q}`);
    } else if (name === "weekly_report") {
      result = await api("GET", "/api/mcp/weekly-report");
    } else if (name === "get_training_status") {
      const q = new URLSearchParams();
      if (args.days) q.set("days", String(args.days));
      result = await api("GET", `/api/mcp/training-status?${q}`);
    } else if (name === "log_journal") {
      result = await api("POST", "/api/mcp/journal", args);
    } else if (name === "list_workouts") {
      const q = new URLSearchParams();
      if (args.days) q.set("days", String(args.days));
      result = await api("GET", `/api/mcp/workouts?${q}`);
    } else if (name === "log_workout") {
      result = await api("POST", "/api/mcp/workouts", args);
    } else if (name === "list_goals") {
      result = await api("GET", "/api/mcp/goals");
    } else if (name === "save_goal") {
      result = await api("POST", "/api/mcp/goals", args);
    } else if (name === "set_coach_recommendation") {
      result = await api("POST", "/api/mcp/coach-recommendation", { days: (args as { days?: unknown }).days });
    } else if (name === "clear_coach_recommendation") {
      result = await api("POST", "/api/mcp/coach-recommendation", { clear: (args as { date?: unknown }).date });
    } else if (name === "get_nutrition") {
      const q = new URLSearchParams();
      if (args.weekStart) q.set("weekStart", String(args.weekStart));
      result = await api("GET", `/api/mcp/nutrition?${q}`);
    } else if (name === "get_week_plan") {
      const q = new URLSearchParams();
      if (args.weekStart) q.set("weekStart", String(args.weekStart));
      result = await api("GET", `/api/mcp/coach-plan?${q}`);
    } else if (name === "update_week_plan") {
      result = await api("POST", "/api/mcp/coach-plan", args);
    } else if (name === "coach_review") {
      const q = new URLSearchParams();
      if (args.days) q.set("days", String(args.days));
      if (args.longDays) q.set("longDays", String(args.longDays));
      result = await api("GET", `/api/mcp/coach-review?${q}`);
    } else {
      throw new Error(`Unknown tool: ${name}`);
    }
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  } catch (err) {
    return {
      content: [{ type: "text", text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
      isError: true,
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[dashboard-mcp] connected via stdio");
