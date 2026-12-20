/**
 * Online-MCP-Server fuer Claude (claude.ai Custom Connector: Handy, Web, Desktop).
 *
 * URL: /api/mcp/remote/<secret>  — Streamable HTTP, zustandslos, JSON-Antworten.
 * <secret> = env MCP_REMOTE_SECRET, sonst abgeleitet aus MCP_API_TOKEN (HMAC). Wer
 * den Link kennt, hat Zugriff — Link wie ein Passwort behandeln. Austausch: neues
 * MCP_REMOTE_SECRET in Vercel setzen.
 *
 * Bewusst nur Trainings- und Ziel-Werkzeuge (keine Mails, keine Kalender-Eintraege). Die Tools
 * rufen die bestehenden /api/mcp/*-Routen dieses Deployments mit dem MCP_API_TOKEN auf.
 */
import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function expectedSecret(): string | null {
  if (process.env.MCP_REMOTE_SECRET && process.env.MCP_REMOTE_SECRET.length >= 24) return process.env.MCP_REMOTE_SECRET;
  const t = process.env.MCP_API_TOKEN;
  if (!t || t.length < 16) return null;
  return createHmac("sha256", t).update("mcp-remote-v1").digest("hex").slice(0, 40);
}

function secretOk(given: string): boolean {
  const exp = expectedSecret();
  if (!exp) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(exp);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Args = Record<string, unknown>;
interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  call: (args: Args) => { method: "GET" | "POST"; path: string; body?: unknown };
}

const q = (args: Args, keys: string[]) => {
  const p = new URLSearchParams();
  for (const k of keys) if (args[k] !== undefined && args[k] !== null) p.set(k, String(args[k]));
  const s = p.toString();
  return s ? `?${s}` : "";
};

// Ziele (Zielkarte) — gleiche Texte wie im lokalen mcp-server
const GOALS_LIST_DESC =
  "Zielkarte lesen: alle Ziele und Etappen (Privat, FH, Beruflich) mit id, parentId, Datum, erledigt, Fortschritt sowie die Rennen, auf die der Trainingscoach hinplant (coachRaces). Vor save_goal aufrufen, um Duplikate zu vermeiden und das passende Eltern-Ziel zu finden.";
const GOALS_SAVE_DESC =
  "Ziel oder Etappe auf der Zielkarte anlegen (ohne id) oder aendern (mit id; done:true hakt ab). Unterordnen per parentId oder parentTitle (z. B. 'Gym', 'Rennen'). race:{name,date} traegt zusaetzlich ein Rennen beim Trainingscoach ein, damit der Wochenplan darauf hinarbeitet (nur bei konkretem Renndatum). REGELN: nur speichern, was der User ausdruecklich gesagt hat — keine Daten, Zeiten oder Zahlen erfinden; fehlt ein Datum, targetDate weglassen (oder kurz nachfragen); Zuordnungen nennen. Vorher die geplanten Eintraege kurz zusammenfassen und erst nach Zustimmung speichern. Nichts wird geloescht.";
const GOALS_SAVE_SCHEMA = {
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
};

const TOOLS: Tool[] = [
  {
    name: "get_training_status",
    description: "Trainer-Snapshot: Day-Score, Recovery-Status, ACWR, HRV vs. Baseline, Schlaf, Ruhepuls, Empfehlung, Workouts der letzten 14 Tage, Journal (Stimmung/Energie/Muskelkater). Zu Beginn jedes Coach-Gespraechs aufrufen.",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 14, description: "Tage rueckwaerts, default 7" } } },
    call: (a) => ({ method: "GET", path: `/api/mcp/training-status${q(a, ["days"])}` }),
  },
  {
    name: "get_week_plan",
    description: "Wochenplan einer Woche (Default aktuelle): Planungsregeln (rules inkl. JSON-Schema), Fakten (facts: feste Wochenstruktur, A/B-Intensitaet, FH-Tage, Pruefungen, Krankheitsverlauf, Garmin-Erholung, Training 14 Tage, Ziele) und aktueller Plan (currentPlan). Vor jeder Plan-Diskussion aufrufen.",
    inputSchema: { type: "object", properties: { weekStart: { type: "string", description: "Montag YYYY-MM-DD (Default: aktuelle Woche)" } } },
    call: (a) => ({ method: "GET", path: `/api/mcp/coach-plan${q(a, ["weekStart"])}` }),
  },
  {
    name: "update_week_plan",
    description: "Speichert eine geaenderte Woche im Dashboard. plan = KOMPLETTE Woche (alle 7 Tage) im Schema aus get_week_plan.rules, ausgehend von currentPlan; nur Besprochenes aendern; vergangene Tage unveraendert; keine Uhrzeiten; pro Session hard (intensive Einheit) und heavyLegs (Hypertrophie-Beintag); optional days[].coachNote. Das Dashboard prueft die Regeln und lehnt Verstoesse mit warnings ab (dann korrigieren). Nur nach Zustimmung des Users. weekReasoning um 'Angepasst am <Datum> (Chat): ...' ergaenzen. Wird automatisch auch in den Google-Kalender uebernommen (ganztaegige [Coach]-Eintraege; nur Coach-Eintraege werden ersetzt, Termine des Users bleiben).",
    inputSchema: {
      type: "object",
      required: ["weekStart", "plan"],
      properties: {
        weekStart: { type: "string", description: "Montag YYYY-MM-DD" },
        plan: { type: "object", description: "{ weekFocus, volumeAdjustPct, weekReasoning, openQuestions, days: [7 x { date, dow, dayFocus, coachNote?, sessions: [...] }] }" },
        apply: { type: "boolean", description: "Default true (auch Google-Kalender). false = nur Dashboard" },
        force: { type: "boolean", description: "Trotz Regelhinweisen speichern (bewusste Ausnahme)" },
      },
    },
    call: (a) => ({ method: "POST", path: "/api/mcp/coach-plan", body: a }),
  },
  {
    name: "list_goals",
    description: GOALS_LIST_DESC,
    inputSchema: { type: "object", properties: {} },
    call: () => ({ method: "GET", path: "/api/mcp/goals" }),
  },
  {
    name: "save_goal",
    description: GOALS_SAVE_DESC,
    inputSchema: GOALS_SAVE_SCHEMA,
    call: (a) => ({ method: "POST", path: "/api/mcp/goals", body: a }),
  },
  {
    name: "get_nutrition",
    description: "Ernaehrung: Ziel je Tag (kcal + Protein/KH/Fett) nach Trainingsplan, berechnet aus eigenen Daten (Garmin-Grundumsatz, Alltagsbewegung, persoenlicher kcal/min je Sportart, Gewicht), dazu Zufuhr laut MyFitnessPal, Rueckblick 14 Tage (Treffer-Quote, Abweichung, Protein g/kg) und Gewichtsprognose. Nicht getrackte Tage = unbekannt.",
    inputSchema: { type: "object", properties: { weekStart: { type: "string", description: "Montag YYYY-MM-DD (Default: aktuelle Woche)" } } },
    call: (a) => ({ method: "GET", path: `/api/mcp/nutrition${q(a, ["weekStart"])}` }),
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
    call: (a) => ({ method: "POST", path: "/api/mcp/coach-recommendation", body: { days: a.days } }),
  },
  {
    name: "clear_coach_recommendation",
    description: "Coach-Empfehlung fuer einen Tag (oder mehrere) loeschen; danach gilt wieder die automatische Empfehlung.",
    inputSchema: { type: "object", required: ["date"], properties: { date: { type: "string", description: "YYYY-MM-DD" } } },
    call: (a) => ({ method: "POST", path: "/api/mcp/coach-recommendation", body: { clear: a.date } }),
  },
  {
    name: "get_health",
    description: "Health-Metriken der letzten N Tage (default 14): latest + 7-Tage-Schnitt pro Kategorie (HRV, Schlaf, Body Battery, Ruhepuls ...) plus Zeitreihe.",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 180 } } },
    call: (a) => ({ method: "GET", path: `/api/mcp/health${q(a, ["days"])}` }),
  },
  {
    name: "coach_review",
    description: "Tiefer Rueckblick: Workouts (RPE/Feeling/Notes), Journal, Health-Trends aktuell vs. vorher, Trainingsprofil, 30-Tage-Aggregate pro Trainingsart. Fuer Wochenrueckblick und Planung.",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 60 }, longDays: { type: "integer", minimum: 7, maximum: 180 } } },
    call: (a) => ({ method: "GET", path: `/api/mcp/coach-review${q(a, ["days", "longDays"])}` }),
  },
  {
    name: "list_workouts",
    description: "Workouts der letzten N Tage (default 30), Garmin + manuell.",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 180 } } },
    call: (a) => ({ method: "GET", path: `/api/mcp/workouts${q(a, ["days"])}` }),
  },
  {
    name: "get_calendar",
    description: "Termine ab heute (nur lesen), default 1 Tag, max 31.",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 31 } } },
    call: (a) => ({ method: "GET", path: `/api/mcp/calendar${q(a, ["days"])}` }),
  },
  {
    name: "log_journal",
    description: "Subjektives Tages-Feedback speichern (mood, energy, motivation, soreness, sleepQuality, workoutFelt je 1-10; ateWell; alcoholDrinks; notes). Idempotent pro Tag, Default heute.",
    inputSchema: {
      type: "object",
      properties: {
        date: { type: "string" },
        mood: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        energy: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        motivation: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        soreness: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        workoutFelt: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        sleepQuality: { type: ["integer", "null"], minimum: 1, maximum: 10 },
        ateWell: { type: ["boolean", "null"] },
        alcoholDrinks: { type: ["integer", "null"], minimum: 0, maximum: 30 },
        notes: { type: ["string", "null"] },
      },
    },
    call: (a) => ({ method: "POST", path: "/api/mcp/journal", body: a }),
  },
  {
    name: "log_workout",
    description: "Manuelles Workout eintragen. type: running|cycling|strength|yoga|swimming|hiking|rowing|other.",
    inputSchema: {
      type: "object",
      required: ["date", "type", "durationSec"],
      properties: {
        date: { type: "string" },
        startTime: { type: "string" },
        type: { type: "string", enum: ["running", "cycling", "strength", "yoga", "swimming", "hiking", "rowing", "other"] },
        name: { type: "string" },
        durationSec: { type: "integer", minimum: 60 },
        distanceM: { type: "number" },
        calories: { type: "number" },
        avgHr: { type: "number" },
        maxHr: { type: "number" },
        notes: { type: "string" },
      },
    },
    call: (a) => ({ method: "POST", path: "/api/mcp/workouts", body: a }),
  },
];

const SERVER_INFO = { name: "performance-hub-coach", version: "1.0.0" };
const INSTRUCTIONS =
  "Trainingscoach-Zugang zu Theos Performance-Hub. Zu Beginn eines Coach-Gespraechs get_training_status und get_week_plan aufrufen; Plan-Aenderungen nur nach Zustimmung mit update_week_plan. Neue oder geaenderte Ziele: erst list_goals, dann nach Zustimmung save_goal (nichts erfinden).";

interface RpcReq { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> }

async function handle(req: RpcReq, origin: string): Promise<unknown | null> {
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: req.id ?? null, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: req.id ?? null, error: { code, message } });
  if (req.id === undefined || req.id === null) return null; // Notification

  switch (req.method) {
    case "initialize": {
      const pv = typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : "2025-03-26";
      return ok({ protocolVersion: pv, capabilities: { tools: {} }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case "tools/call": {
      const name = String(req.params?.name ?? "");
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return err(-32602, `Unknown tool: ${name}`);
      const args = (req.params?.arguments ?? {}) as Args;
      const { method, path, body } = tool.call(args);
      try {
        const res = await fetch(origin + path, {
          method,
          headers: {
            Authorization: `Bearer ${process.env.MCP_API_TOKEN ?? ""}`,
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          cache: "no-store",
        });
        const text = await res.text();
        return ok({
          content: [{ type: "text", text: res.ok ? text : `HTTP ${res.status}: ${text.slice(0, 4000)}` }],
          isError: !res.ok,
        });
      } catch (e) {
        return ok({ content: [{ type: "text", text: `Fehler: ${e instanceof Error ? e.message : String(e)}` }], isError: true });
      }
    }
    default:
      return err(-32601, `Method not found: ${req.method}`);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ secret: string }> }) {
  const { secret } = await ctx.params;
  if (!secretOk(secret)) return NextResponse.json({ error: "not found" }, { status: 404 });

  let payload: RpcReq | RpcReq[];
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const origin = new URL(req.url).origin;
  if (Array.isArray(payload)) {
    const out = (await Promise.all(payload.map((p) => handle(p, origin)))).filter((x) => x !== null);
    return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
  }
  const out = await handle(payload, origin);
  return out === null ? new NextResponse(null, { status: 202 }) : NextResponse.json(out);
}

// Kein Server-Push (zustandslos): GET-Stream nicht angeboten
export async function GET(_req: Request, ctx: { params: Promise<{ secret: string }> }) {
  const { secret } = await ctx.params;
  if (!secretOk(secret)) return NextResponse.json({ error: "not found" }, { status: 404 });
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
