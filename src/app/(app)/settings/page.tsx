"use client";

import { useSearchParams } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useQuery } from "@tanstack/react-query";
import { Mail, Calendar as CalendarIcon, HeartPulse, Sparkles, AlertTriangle, Check } from "lucide-react";
import { OAuthSetupGuide } from "@/components/settings/oauth-setup-guide";
import { TrainingProfileForm } from "@/components/settings/training-profile-form";
import { KeyLiftsForm } from "@/components/settings/key-lifts-form";
import { DataExport } from "@/components/settings/data-export";
import { PushNotificationsCard } from "@/components/settings/push-notifications-card";
import { PageHeader } from "@/components/layout/page-header";

interface AccountStatus {
  email: string;
  kind: "PRIVATE" | "BUSINESS";
  isPrimary: boolean;
  connected: boolean;
}

// Uebersetzt die error-Codes aus dem OAuth-Callback in verstaendliche Hinweise.
function oauthErrorHint(code: string, detail?: string | null): string {
  const callbackUri = typeof window !== "undefined"
    ? `${window.location.origin}/api/auth/google/callback`
    : "<deine-domain>/api/auth/google/callback";
  if (code === "google_redirect_uri_mismatch" || code === "google_invalid_request") {
    return `Google lehnt die Redirect-URI ab. In der Google Cloud Console beim OAuth-Client unter »Authorized redirect URIs« exakt diese Zeile eintragen: ${callbackUri}`;
  }
  if (code === "google_access_denied") {
    return "Zugriff abgelehnt. Falls die App im Consent-Screen auf »Testing« steht, musst du deine Google-Adresse als Test-User eintragen — und im Google-Dialog alle Kalender-Haekchen bestaetigen.";
  }
  if (code === "no_refresh_token") {
    return "Google hat keinen Refresh-Token geschickt (die App war schon freigegeben). Entferne die App einmal unter myaccount.google.com/permissions und verbinde dann erneut.";
  }
  if (code === "no_email") return "Konnte deine Google-Adresse nicht lesen — bitte erneut versuchen.";
  if (code === "missing_code") return "Google hat keinen Autorisierungs-Code zurueckgegeben — bitte erneut versuchen.";
  if (code === "callback_failed") return `Interner Fehler beim Verbinden${detail ? `: ${detail}` : ""}. Bitte erneut versuchen.`;
  if (code.startsWith("google_")) return `Google meldete: ${code.slice(7)}.`;
  return "Bitte erneut versuchen.";
}

interface StatusResponse {
  oauthConfigured: boolean;
  accounts: AccountStatus[];
}

export default function SettingsPage() {
  const params = useSearchParams();
  const error = params.get("error");
  const connected = params.get("connected");

  const { data } = useQuery<StatusResponse>({
    queryKey: ["google-accounts"],
    queryFn: async () => {
      const res = await fetch("/api/auth/google/status");
      if (!res.ok) return { oauthConfigured: false, accounts: [] };
      return res.json();
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Einstellungen" subtitle="Verbinde Konten und konfiguriere Integrationen." />

      {error === "oauth_not_configured" && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-800 rounded-lg p-3 text-sm flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>Google OAuth ist noch nicht konfiguriert. Anleitung weiter unten.</span>
        </div>
      )}
      {error && error !== "oauth_not_configured" && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-800 rounded-lg p-3 text-sm flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">Verbinden fehlgeschlagen.</p>
            <p className="text-xs mt-1 opacity-90">{oauthErrorHint(error, params.get("detail"))}</p>
          </div>
        </div>
      )}
      {connected && (
        <div className="bg-primary/15 border border-primary/30 rounded-lg p-3 text-sm flex items-center gap-2">
          <Check className="h-4 w-4 text-primary" />
          <span>
            <span className="font-medium">{connected}</span> erfolgreich verbunden.
          </span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarIcon className="h-4 w-4" /> Google-Konten
          </CardTitle>
          <CardDescription>
            Das private Google-Konto ist Source of Truth fuer den Kalender. Ein optionales
            Business-Konto wird im Dashboard parallel angezeigt.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {data && !data.oauthConfigured && (
            <div className="bg-amber-500/10 border border-amber-500/30 text-amber-800 rounded-lg p-3 text-sm flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">Google OAuth noch nicht konfiguriert.</p>
                <p className="text-xs mt-1 opacity-80">
                  Setup-Anleitung unten — direkt fuer deinen Production-VPS.
                </p>
              </div>
            </div>
          )}
          {(data?.accounts ?? []).map((acc) => (
            <div
              key={acc.email}
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 border border-border rounded-lg"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium truncate">{acc.email}</p>
                  {acc.isPrimary && <Badge variant="biz">Primary</Badge>}
                  {acc.connected ? (
                    <Badge variant="biz">Verbunden</Badge>
                  ) : (
                    <Badge variant="outline">Nicht verbunden</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {acc.kind === "PRIVATE" ? "Privat" : "Business"}
                </p>
              </div>
              {data?.oauthConfigured ? (
                <Button asChild variant={acc.connected ? "outline" : "default"} size="sm">
                  <a href={`/api/auth/google/connect?kind=${acc.kind}`}>
                    {acc.connected ? "Neu verbinden" : "Verbinden"}
                  </a>
                </Button>
              ) : (
                <Button size="sm" disabled>
                  Setup erforderlich
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {data && !data.oauthConfigured && <OAuthSetupGuide />}

      <PushNotificationsCard />
      <TrainingProfileForm />
      <KeyLiftsForm />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-4 w-4" /> Gmail-Inboxen
            <Badge variant="outline" className="ml-1">Phase 3</Badge>
          </CardTitle>
          <CardDescription>
            Aggregierte Inbox aus beiden Google-Konten — kommt in Phase 3 zusammen mit dem Daily
            Coach. Sobald die Google-Konten oben verbunden sind, wird der Gmail-Scope automatisch
            mit aktiviert.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground">
            Geplant: ungelesene Mails nach Account getrennt, &laquo;Needs Reply&raquo;-Filter,
            Schnellantwort direkt vom Dashboard, automatische Verknuepfung mit Projekten/ToDos.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" /> Daily Coach (Phase 3)
          </CardTitle>
          <CardDescription>Anthropic Claude API — taeglicher Morgenbriefing.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" disabled>In Phase 3 verfuegbar</Button>
        </CardContent>
      </Card>

      <DataExport />
    </div>
  );
}
