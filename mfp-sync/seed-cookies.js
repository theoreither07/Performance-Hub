/**
 * Einmaliges Seeding: importiert cookies.txt (Netscape) in das persistente
 * Chrome-Profil des Session-Keepers. Danach ist das Profil "eingeloggt", ohne
 * dass der Cloudflare-Turnstile-Login durchlaufen werden muss — der headless
 * refresh-cookies.js kann die Session ab dann selbst am Leben halten.
 *
 * Aufruf: node seed-cookies.js
 */
const fs = require("fs");
const { launch, hardenPage, isLoggedIn, exportCookies, COOKIES_TXT, DIARY_URL } = require("./browser-session");

function parseNetscape(file) {
  const out = [];
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const p = raw.split("\t");
    if (p.length < 7) continue;
    const [domain, , path, secure, expiry, name, value] = p;
    if (!domain.includes("myfitnesspal.com")) continue; // nur MFP seeden
    const c = {
      name,
      value,
      domain,
      path: path || "/",
      secure: secure === "TRUE",
      httpOnly: false,
    };
    const exp = Number(expiry);
    if (Number.isFinite(exp) && exp > 0) c.expires = exp;
    out.push(c);
  }
  return out;
}

(async () => {
  const cookies = parseNetscape(COOKIES_TXT);
  if (cookies.length === 0) {
    console.error("[seed] keine myfitnesspal.com-Cookies in cookies.txt gefunden");
    process.exit(1);
  }
  const browser = await launch({ headless: true });
  try {
    const page = (await browser.pages())[0] ?? (await browser.newPage());
    await hardenPage(page);
    await page.setCookie(...cookies);
    console.log(`[seed] ${cookies.length} Cookies ins Profil gesetzt, lade Diary...`);
    await page.goto(DIARY_URL, { waitUntil: "networkidle2", timeout: 90_000 });
    for (let i = 0; i < 8 && /challenge|just a moment/i.test(await page.title()); i++) {
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (await isLoggedIn(page)) {
      const n = await exportCookies(page);
      console.log(`[seed] OK — Profil eingeloggt, ${n} frische Cookies re-exportiert.`);
      process.exit(0);
    }
    console.error("[seed] Profil nach Seeding NICHT eingeloggt (Cloudflare/Session abgelehnt).");
    process.exit(3);
  } finally {
    await browser.close().catch(() => {});
  }
})().catch((e) => { console.error(`[seed] Fehler: ${e.message}`); process.exit(1); });
