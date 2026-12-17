/**
 * Gemeinsame Puppeteer-Helfer fuer den MFP-Session-Keeper.
 *
 * Kernidee: Ein persistentes Chrome-Profil (.chrome-profile/, gitignored) bleibt
 * dauerhaft bei myfitnesspal.com eingeloggt — wie ein normaler Browser, den man
 * nie schliesst. MFP haelt Browser-Sessions ueber Refresh-Tokens im Profil am
 * Leben; die kurzlebigen Session-Cookies, die sync.py braucht, werden bei jedem
 * Seitenaufruf neu gemintet. Der bisherige manuelle Cookie-Export (alle ~2 Tage
 * abgelaufen, siehe CLAUDE.md) entfaellt damit.
 */
const path = require("path");
const fs = require("fs");
const puppeteer = require("puppeteer");

const PROFILE_DIR = path.join(__dirname, ".chrome-profile");
const COOKIES_TXT = process.env.MFP_COOKIES_FILE || path.join(__dirname, "cookies.txt");
const DIARY_URL = "https://www.myfitnesspal.com/food/diary";

async function launch({ headless }) {
  return puppeteer.launch({
    headless,
    userDataDir: PROFILE_DIR,
    defaultViewport: headless ? { width: 1366, height: 900 } : null,
    // Cloudflare Turnstile ("Ich bin ein Mensch") blockt sonst den Login, weil es
    // die Puppeteer-Automatisierung erkennt. --disable-blink-features + das Weglassen
    // von --enable-automation entfernen die wichtigsten Signale; hardenPage() unten
    // raeumt navigator.webdriver etc. weg.
    ignoreDefaultArgs: ["--enable-automation"],
    args: [
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-features=Translate,IsolateOrigins,site-per-process",
      "--disable-blink-features=AutomationControlled",
      "--lang=de-DE,de",
    ],
  });
}

/**
 * Entfernt die verbleibenden Automatisierungs-Fingerprints einer Page, BEVOR
 * navigiert wird. Muss vor page.goto() aufgerufen werden.
 */
async function hardenPage(page) {
  try {
    const ua = (await page.browser().userAgent()).replace(/Headless/gi, "");
    await page.setUserAgent(ua);
  } catch {
    // userAgent() kann kurz nach Launch fehlschlagen — nicht fatal
  }
  await page.evaluateOnNewDocument(() => {
    // navigator.webdriver ist das Haupt-Signal, an dem Turnstile Bots erkennt.
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    Object.defineProperty(navigator, "languages", { get: () => ["de-DE", "de", "en"] });
    Object.defineProperty(navigator, "plugins", { get: () => [1, 2, 3, 4, 5] });
    // Manche Checks erwarten ein window.chrome-Objekt in echtem Chrome.
    // @ts-ignore
    window.chrome = window.chrome || { runtime: {} };
  });
}

/**
 * Prueft ob die aktuelle Seite als eingeloggt gilt.
 * MFP leitet ausgeloggte Besucher vom Diary auf /account/login um; zusaetzlich
 * checken wir den Auth-Token-Cookie als zweites Signal.
 */
async function isLoggedIn(page) {
  const url = page.url();
  if (/\/account\/login|\/authorize|auth\.myfitnesspal/.test(url)) return false;
  const cookies = await page.browserContext().cookies();
  const hasAuth = cookies.some(
    (c) =>
      /myfitnesspal\.com$/.test(c.domain.replace(/^\./, "")) &&
      /^(auth[-_]?token|access[-_]?token|__Secure-next-auth\.session-token|next-auth\.session-token)/i.test(c.name),
  );
  // Fallback: Diary-DOM vorhanden (Tabelle/Datum) und keine Login-Maske
  if (hasAuth) return true;
  return page
    .evaluate(() => !document.querySelector('form[action*="login"], input[type="password"]'))
    .catch(() => false);
}

/**
 * Exportiert alle *.myfitnesspal.com-Cookies im Netscape-Format nach cookies.txt —
 * exakt das Format, das sync.py (MozillaCookieJar) laedt.
 */
async function exportCookies(page) {
  const all = await page.browserContext().cookies();
  const mfp = all.filter((c) => c.domain.includes("myfitnesspal.com"));
  if (mfp.length === 0) throw new Error("Keine myfitnesspal.com-Cookies im Browser-Profil gefunden");

  const lines = [
    "# Netscape HTTP Cookie File",
    "# Automatisch exportiert vom MFP-Session-Keeper (mfp-sync/refresh-cookies.js)",
    "# NICHT committen — enthaelt Session-Tokens (gitignored).",
    "",
  ];
  for (const c of mfp) {
    const domain = c.domain.startsWith(".") ? c.domain : c.domain;
    const includeSubdomains = c.domain.startsWith(".") ? "TRUE" : "FALSE";
    const expires = c.expires && c.expires > 0 ? Math.floor(c.expires) : 0;
    lines.push(
      [
        domain,
        includeSubdomains,
        c.path || "/",
        c.secure ? "TRUE" : "FALSE",
        String(expires),
        c.name,
        c.value,
      ].join("\t"),
    );
  }
  // Atomar schreiben: erst Temp-Datei, dann Rename — sync.py liest nie halbe Dateien.
  const tmp = COOKIES_TXT + ".tmp";
  fs.writeFileSync(tmp, lines.join("\n") + "\n", "utf8");
  fs.renameSync(tmp, COOKIES_TXT);
  return mfp.length;
}

module.exports = { launch, hardenPage, isLoggedIn, exportCookies, PROFILE_DIR, COOKIES_TXT, DIARY_URL };
