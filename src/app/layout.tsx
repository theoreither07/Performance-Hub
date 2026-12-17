import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

// „Messinstrument“-Typografie: Plex Sans fuer UI, Plex Mono fuer Messwerte
// (.font-data). Self-hosted via next/font — kein Google-CDN zur Laufzeit.
const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME ?? "Personal Dashboard";

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Persoenliches Dashboard fuer ToDos, Health, Kalender und mehr.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Dashboard" },
};

export const viewport: Viewport = {
  themeColor: "#f7f7f5",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de" className={`${plexSans.variable} ${plexMono.variable}`} suppressHydrationWarning>
      <head>
        {/* ?v=2: neues Logo (Messinstrument) — Version erhoehen, wenn sich die Icons wieder aendern */}
        <link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png?v=2" />
        <link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png?v=2" />
        <link rel="icon" type="image/svg+xml" href="/icons/icon.svg?v=2" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/icon-180.png?v=2" />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
