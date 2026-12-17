/**
 * AI-Client: Provider-Abstraktion mit Fallback.
 *
 * Primaer: Nvidia AI Foundry (OpenAI-kompatibel) — kostenlos fuer der User.
 *   Base URL: https://integrate.api.nvidia.com/v1
 *   Auth:     Authorization: Bearer nvapi-...
 *   Model:    meta/llama-3.3-70b-instruct (gross, gut fuer strukturierte Analyse)
 *
 * Fallback: Anthropic Messages API.
 *   POST https://api.anthropic.com/v1/messages
 *   Headers: x-api-key + anthropic-version: 2023-06-01
 *   Model:    claude-opus-4-7
 */

const NVIDIA_BASE = "https://integrate.api.nvidia.com/v1";
const NVIDIA_MODEL = process.env.NVIDIA_MODEL || "meta/llama-3.3-70b-instruct";
const ANTHROPIC_BASE = "https://api.anthropic.com/v1/messages";
// Konfigurierbar; Default Sonnet (schnell + guenstig + stark genug fuer die Planung).
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5";
const ANTHROPIC_VERSION = "2023-06-01";
// Google Gemini (kostenloser API-Key ueber AI Studio) — schneller/staerker als das
// NVIDIA-Gratismodell. Key: GEMINI_API_KEY. Modell konfigurierbar via GEMINI_MODEL.
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiResult {
  provider: "nvidia" | "anthropic" | "gemini";
  model: string;
  text: string;
}

export interface AiError {
  provider: string;
  status?: number;
  message: string;
}

// Per-Provider Timeout in ms — Wochenplaene brauchen lange (große Antworten bis 6000 tokens).
// Nvidia Free-Tier laeuft nur mit ~20 tok/s → ein voller Plan kann mehrere Minuten
// dauern; darum grosszuegiger Timeout, damit es nicht mitten in der Generierung abbricht.
// Fuer schnelle Generierung besser ANTHROPIC_API_KEY setzen (Claude ist um ein Vielfaches schneller).
const NVIDIA_TIMEOUT_MS = Number(process.env.NVIDIA_TIMEOUT_MS) || 240_000;
const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS) || 120_000;
const ANTHROPIC_TIMEOUT_MS = Number(process.env.ANTHROPIC_TIMEOUT_MS) || 150_000;

function withTimeout(signal: AbortSignal | undefined, ms: number): { signal: AbortSignal; cancel: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`timeout after ${ms}ms`)), ms);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", () => controller.abort(signal.reason));
  }
  return { signal: controller.signal, cancel: () => clearTimeout(timer) };
}

async function callNvidia(messages: AiMessage[], maxTokens = 2500): Promise<AiResult> {
  const key = process.env.NVIDIA_API_KEY;
  if (!key) throw { provider: "nvidia", message: "NVIDIA_API_KEY not configured" } as AiError;
  const t = withTimeout(undefined, NVIDIA_TIMEOUT_MS);
  try {
    const res = await fetch(`${NVIDIA_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model: NVIDIA_MODEL,
        messages,
        max_tokens: maxTokens,
        temperature: 0.5,
        top_p: 0.9,
        stream: false,
      }),
      signal: t.signal,
    });
    if (!res.ok) {
      const body = await res.text();
      throw { provider: "nvidia", status: res.status, message: body.slice(0, 500) } as AiError;
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? "";
    if (!text) throw { provider: "nvidia", message: "Empty completion" } as AiError;
    return { provider: "nvidia", model: NVIDIA_MODEL, text };
  } catch (err) {
    if ((err as Error).name === "AbortError" || (err as Error).message?.includes("timeout")) {
      throw { provider: "nvidia", message: `timeout after ${NVIDIA_TIMEOUT_MS}ms` } as AiError;
    }
    throw err;
  } finally {
    t.cancel();
  }
}

async function callGemini(
  messages: AiMessage[],
  maxTokens = 2500,
  opts: { search?: boolean } = {},
): Promise<AiResult> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw { provider: "gemini", message: "GEMINI_API_KEY not configured" } as AiError;

  const systemMsg = messages.find((m) => m.role === "system");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));

  const t = withTimeout(undefined, GEMINI_TIMEOUT_MS);
  try {
    const res = await fetch(`${GEMINI_BASE}/models/${GEMINI_MODEL}:generateContent?key=${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(systemMsg ? { system_instruction: { parts: [{ text: systemMsg.content }] } } : {}),
        contents,
        // Google-Suche als "Plug-in": erlaubt dem Coach, aktuelle Sportwissenschaft
        // aus dem Web zu ziehen (Studien, Methoden, Richtwerte). Nur wo kein striktes
        // JSON gebraucht wird (Chat), sonst wuerde Grounding-Prosa das JSON stoeren.
        ...(opts.search ? { tools: [{ google_search: {} }] } : {}),
        generationConfig: {
          maxOutputTokens: maxTokens,
          temperature: 0.5,
          // Thinking nur beim JSON-Modus abschalten (sonst frisst der Denk-Teil das
          // Output-Budget). Bei aktivierter Suche darf er denken (bessere Recherche).
          ...(opts.search ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
        },
      }),
      signal: t.signal,
    });
    if (!res.ok) {
      const body = await res.text();
      throw { provider: "gemini", status: res.status, message: body.slice(0, 500) } as AiError;
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? "")
      .join("")
      .trim();
    if (!text) throw { provider: "gemini", message: "Empty completion" } as AiError;
    return { provider: "gemini", model: GEMINI_MODEL, text };
  } catch (err) {
    if ((err as Error).name === "AbortError" || (err as Error).message?.includes("timeout")) {
      throw { provider: "gemini", message: `timeout after ${GEMINI_TIMEOUT_MS}ms` } as AiError;
    }
    throw err;
  } finally {
    t.cancel();
  }
}

async function callAnthropic(messages: AiMessage[], maxTokens = 2500): Promise<AiResult> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw { provider: "anthropic", message: "ANTHROPIC_API_KEY not configured" } as AiError;

  const systemMsg = messages.find((m) => m.role === "system");
  const convo = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role, content: m.content }));

  const t = withTimeout(undefined, ANTHROPIC_TIMEOUT_MS);
  try {
    const res = await fetch(ANTHROPIC_BASE, {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": ANTHROPIC_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: ANTHROPIC_MODEL,
        max_tokens: maxTokens,
        system: systemMsg?.content,
        messages: convo,
      }),
      signal: t.signal,
    });
    if (!res.ok) {
      const body = await res.text();
      throw { provider: "anthropic", status: res.status, message: body.slice(0, 500) } as AiError;
    }
    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const text = (data.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("")
      .trim();
    if (!text) throw { provider: "anthropic", message: "Empty completion" } as AiError;
    return { provider: "anthropic", model: ANTHROPIC_MODEL, text };
  } catch (err) {
    if ((err as Error).name === "AbortError" || (err as Error).message?.includes("timeout")) {
      throw { provider: "anthropic", message: `timeout after ${ANTHROPIC_TIMEOUT_MS}ms` } as AiError;
    }
    throw err;
  } finally {
    t.cancel();
  }
}

/**
 * Gratis-zuerst: Gemini → Nvidia → Anthropic. Jeder Provider ohne Key wirft
 * sofort "not configured" und wird uebersprungen. Fuer Daily Briefing etc.
 */
export async function completeWithFallback(
  messages: AiMessage[],
  maxTokens = 2500,
): Promise<AiResult> {
  const errors: AiError[] = [];
  for (const [label, fn] of [
    ["Gemini", callGemini],
    ["Nvidia", callNvidia],
    ["Anthropic", callAnthropic],
  ] as const) {
    try {
      return await fn(messages, maxTokens);
    } catch (err) {
      errors.push(err as AiError);
      console.error(`[ai] ${label} failed:`, (err as AiError).message);
    }
  }
  throw new Error(
    `Alle AI-Provider fehlgeschlagen: ${errors.map((e) => `${e.provider}: ${e.message}`).join(" | ")}`,
  );
}

/**
 * Coach-Chat mit Internet-Zugriff: Gemini + Google-Suche (aktuelle Sportwissenschaft,
 * Studien, Richtwerte) als bevorzugter Weg, danach Gemini ohne Suche → Nvidia → Anthropic.
 * Nur fuer Freitext-Antworten (Chat) — nicht fuer striktes JSON.
 */
export async function completeWithSearch(
  messages: AiMessage[],
  maxTokens = 2000,
): Promise<AiResult> {
  const errors: AiError[] = [];
  try {
    return await callGemini(messages, maxTokens, { search: true });
  } catch (err) {
    errors.push(err as AiError);
    console.error("[ai] Gemini(search) failed, fallback ohne Suche:", (err as AiError).message);
  }
  for (const [label, fn] of [
    ["Gemini", callGemini],
    ["Nvidia", callNvidia],
    ["Anthropic", callAnthropic],
  ] as const) {
    try {
      return await fn(messages, maxTokens);
    } catch (err) {
      errors.push(err as AiError);
      console.error(`[ai] ${label} failed:`, (err as AiError).message);
    }
  }
  throw new Error(
    `Alle AI-Provider fehlgeschlagen: ${errors.map((e) => `${e.provider}: ${e.message}`).join(" | ")}`,
  );
}

/**
 * Anthropic-only. Fuer Use-Cases die zwingend strukturiertes/komplexes Reasoning brauchen
 * (Wochenplaner, tiefer Vergleich). Keine Nvidia-Fallback.
 */
export async function completeWithAnthropic(
  messages: AiMessage[],
  maxTokens = 4000,
): Promise<AiResult> {
  return callAnthropic(messages, maxTokens);
}

/**
 * Beste verfuegbare Qualitaet fuer Coach/Wochenplaner: Anthropic (falls Key) →
 * Gemini (gratis, gut) → Nvidia (gratis, langsam). Provider ohne Key werfen sofort
 * "not configured" und werden uebersprungen. So nutzt der Coach automatisch Gemini,
 * sobald GEMINI_API_KEY gesetzt ist — ohne Anthropic-Kosten.
 */
export async function completeWithAnthropicFirst(
  messages: AiMessage[],
  maxTokens = 4000,
): Promise<AiResult> {
  const errors: AiError[] = [];
  for (const [label, fn] of [
    ["Anthropic", callAnthropic],
    ["Gemini", callGemini],
    ["Nvidia", callNvidia],
  ] as const) {
    try {
      return await fn(messages, maxTokens);
    } catch (err) {
      errors.push(err as AiError);
      console.error(`[ai] ${label} failed:`, (err as AiError).message);
    }
  }
  throw new Error(
    `Alle AI-Provider fehlgeschlagen: ${errors.map((e) => `${e.provider}: ${e.message}`).join(" | ")}`,
  );
}
