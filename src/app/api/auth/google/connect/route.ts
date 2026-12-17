import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import { buildOAuthAuthUrl } from "@/lib/api/google-fetch";

const SCOPES = [
  // calendar.events deckt Read + Write von Events ab (Phase 4 Schreiben).
  "https://www.googleapis.com/auth/calendar.events",
  // calendar.readonly zusaetzlich, damit calendarList.list (Listing der verfuegbaren Kalender)
  // funktioniert — calendar.events allein erlaubt keinen CalendarList-Read (=> 403 nach reconnect).
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
];

export async function GET(req: Request) {
  // Liegt unter dem oeffentlichen /api/auth-Prefix (Middleware laesst durch) —
  // Account-Linking darf aber nur ein eingeloggter User anstossen.
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const kind = searchParams.get("kind") === "BUSINESS" ? "BUSINESS" : "PRIVATE";

  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.redirect(
      new URL("/settings?error=oauth_not_configured", process.env.NEXTAUTH_URL ?? req.url),
    );
  }

  // userId in den state legen: Nach dem Rueck-Redirect von Google trifft der
  // Callback ggf. ohne Session-Cookie ein (anderer Host/Domain) — dann findet er
  // den User ueber diese ID statt an "Not authenticated" zu scheitern.
  const me = await prisma.user.findUnique({ where: { email: session.user.email } });
  const state = `${kind}|${me?.id ?? ""}`;

  const redirectUri = `${process.env.NEXTAUTH_URL ?? "http://localhost:3001"}/api/auth/google/callback`;
  const url = buildOAuthAuthUrl({
    scope: SCOPES,
    state,
    loginHint: kind === "BUSINESS" ? process.env.GOOGLE_BUSINESS_EMAIL : process.env.GOOGLE_PRIVATE_EMAIL,
    redirectUri,
    accessType: "offline",
    prompt: "consent",
  });

  return NextResponse.redirect(url);
}
