import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { resolveUser } from "@/lib/api/get-user";
import { syncCalendarsForAccount } from "@/lib/api/google-calendar";
import { exchangeCodeForTokens, gmailUserProfile, googleUserinfoEmail } from "@/lib/api/google-fetch";

function baseUrl(req: Request): string {
  return process.env.NEXTAUTH_URL ?? req.url;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const base = baseUrl(req);

  // Google meldet Fehler (z.B. access_denied, redirect_uri_mismatch) direkt hier zurueck.
  const googleError = searchParams.get("error");
  if (googleError) {
    return NextResponse.redirect(new URL(`/settings?error=${encodeURIComponent("google_" + googleError)}`, base));
  }

  const code = searchParams.get("code");
  // state = "PRIVATE|<userId>" bzw. "BUSINESS|<userId>"
  const rawState = searchParams.get("state") ?? "";
  const [statePart, stateUserId] = rawState.split("|");
  const kind = statePart === "BUSINESS" ? "BUSINESS" : "PRIVATE";

  if (!code) {
    return NextResponse.redirect(new URL("/settings?error=missing_code", base));
  }

  try {
    const redirectUri = `${process.env.NEXTAUTH_URL ?? "http://localhost:3001"}/api/auth/google/callback`;
    const tokens = await exchangeCodeForTokens({ code, redirectUri });
    if (!tokens.refresh_token) {
      // Kein refresh_token => meist weil die App die Zustimmung schon hatte.
      // prompt=consent erzwingt ihn eigentlich; falls doch nicht: einmal die
      // App-Freigabe unter myaccount.google.com/permissions entfernen.
      return NextResponse.redirect(new URL("/settings?error=no_refresh_token", base));
    }

    // Email holen: zuerst OAuth2-userinfo (nur userinfo.email noetig, wird immer
    // gewaehrt), sonst Gmail-Profil als Fallback. So scheitert es nicht daran,
    // dass der User den Gmail-Scope im Consent-Dialog abgewaehlt hat.
    const email =
      (await googleUserinfoEmail(tokens.access_token)) ??
      (await gmailUserProfile(tokens.access_token).catch(() => null))?.emailAddress ??
      null;
    if (!email) {
      return NextResponse.redirect(new URL("/settings?error=no_email", base));
    }

    // User robust bestimmen: Session (falls Cookie mitkam) -> userId aus state ->
    // einziger User (Single-User-Dashboard). So scheitert der Callback nicht an
    // fehlender Session nach dem Cross-Domain-Redirect von Google.
    const user = await resolveUser(stateUserId || null);
    const isPrimary = kind === "PRIVATE";

    const acc = await prisma.googleAccount.upsert({
      where: { email },
      update: {
        userId: user.id,
        kind,
        refreshToken: tokens.refresh_token,
        isPrimary,
        scopes: tokens.scope?.split(" ") ?? [],
      },
      create: {
        userId: user.id,
        kind,
        email,
        refreshToken: tokens.refresh_token,
        isPrimary,
        scopes: tokens.scope?.split(" ") ?? [],
      },
    });

    // Aufraeumen: verwaiste Platzhalter-/Leer-Accounts desselben Kind ohne
    // Refresh-Token entfernen, damit sie den echten Account nicht verdecken.
    await prisma.googleAccount.deleteMany({
      where: { userId: user.id, kind, refreshToken: "", email: { not: email } },
    });

    try {
      await syncCalendarsForAccount(acc.id);
    } catch (err) {
      console.error("[oauth] calendar sync after connect failed", err);
    }

    return NextResponse.redirect(new URL("/settings?connected=" + encodeURIComponent(email), base));
  } catch (err) {
    console.error("[oauth] callback failed", err);
    const msg = err instanceof Error ? err.message : "unknown";
    return NextResponse.redirect(new URL(`/settings?error=callback_failed&detail=${encodeURIComponent(msg.slice(0, 120))}`, base));
  }
}
