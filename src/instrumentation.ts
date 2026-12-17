/**
 * Laeuft einmal beim Start jeder Server-Instanz (auch auf Vercel).
 * Vercel-Funktionen laufen in UTC und erlauben keine eigene TZ-Umgebungsvariable.
 * Viele Routen rechnen mit startOfDay/endOfDay in Serverzeit — die muss Wiener
 * Zeit sein, sonst verschieben sich "heute"-Grenzen um 1-2 Stunden.
 * Node uebernimmt eine zur Laufzeit gesetzte process.env.TZ sofort.
 */
export async function register() {
  if (!process.env.TZ || process.env.TZ === "UTC" || process.env.TZ === ":UTC") {
    process.env.TZ = "Europe/Vienna";
  }
}
