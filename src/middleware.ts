import { NextResponse } from "next/server";
import { auth } from "@/auth";

// Schuetzt alle Routes ausser:
// - /signin (Login-Seite)
// - /api/auth/* (NextAuth + bestehende Google-OAuth fuer Calendar)
// - /_next/*, /icons/*, /manifest.webmanifest, /sw.js, /favicon (Assets/PWA)
// - /api/health (Healthcheck unauth, fuer Docker)
const PUBLIC_PREFIXES = [
  "/signin",
  "/api/auth",
  "/api/mcp", // MCP-Endpoints haben eigene Bearer-Token-Auth (mcp-auth.ts)
  "/api/coach/auto-generate", // Cron-Endpoint mit eigenem Token-Check
  "/api/coach/weekly-plan/auto-generate", // Weekly-Plan Cron mit eigenem Token-Check
  "/api/coach/week-plan/clear", // Clear-Endpoint mit Cron-Token + User-Session Dual-Auth
  "/_next",
  "/icons",
  "/manifest.webmanifest",
  "/sw.js",
  "/favicon.ico",
];

// Exakte Pfade ohne Prefix-Matching. "/api/health" darf NICHT als Prefix
// freigegeben werden, sonst sind alle /api/health/*-Datenendpunkte
// (Metriken, Gewicht, Ernaehrung, ...) ohne Login erreichbar.
const PUBLIC_EXACT = [
  "/api/health", // Healthcheck (Docker) — nur die Wurzel-Route
];

export default auth((req) => {
  const { pathname } = req.nextUrl;

  if (PUBLIC_EXACT.includes(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  if (!req.auth) {
    const url = req.nextUrl.clone();
    url.pathname = "/signin";
    url.searchParams.set("from", pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
});

export const config = {
  // Match auf alles ausser statische Assets
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
