/**
 * Einmaliger interaktiver Login: `npm run login` (in mfp-sync/).
 *
 * Oeffnet ein sichtbares Chrome-Fenster mit dem persistenten Profil. Dort normal
 * bei MyFitnessPal einloggen ("Angemeldet bleiben" aktiviert lassen). Das Skript
 * erkennt den erfolgreichen Login, exportiert direkt die ersten Cookies und
 * beendet sich. Danach laeuft der Hintergrund-Sync ohne weiteres Zutun.
 */
const { launch, hardenPage, isLoggedIn, exportCookies, DIARY_URL } = require("./browser-session");

const LOGIN_TIMEOUT_MIN = 30;

(async () => {
  const browser = await launch({ headless: false });
  const page = (await browser.pages())[0] ?? (await browser.newPage());
  await hardenPage(page); // Cloudflare-Turnstile-Bypass VOR der ersten Navigation
  await page.goto(DIARY_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });

  console.log("");
  console.log("==================================================================");
  console.log("Bitte im Chrome-Fenster bei MyFitnessPal einloggen (falls noetig).");
  console.log(`Warte bis zu ${LOGIN_TIMEOUT_MIN} Minuten auf erfolgreichen Login...`);
  console.log("==================================================================");
  console.log("");

  const deadline = Date.now() + LOGIN_TIMEOUT_MIN * 60_000;
  let ok = false;
  while (Date.now() < deadline) {
    try {
      if (page.url().includes("myfitnesspal.com") && (await isLoggedIn(page))) {
        // Diary einmal frisch laden, damit alle Session-Cookies gesetzt sind
        await page.goto(DIARY_URL, { waitUntil: "networkidle2", timeout: 60_000 });
        if (await isLoggedIn(page)) {
          ok = true;
          break;
        }
      }
    } catch {
      // Seite navigiert gerade / Fenster kurz nicht ansprechbar — weiter warten
    }
    await new Promise((r) => setTimeout(r, 3000));
  }

  if (!ok) {
    console.error("Login nicht erkannt (Timeout). Bitte erneut `npm run login` ausfuehren.");
    await browser.close();
    process.exit(3);
  }

  const n = await exportCookies(page);
  console.log(`Login erkannt — ${n} Cookies exportiert. Profil bleibt eingeloggt.`);
  console.log("Der Hintergrund-Sync (Task Scheduler) laeuft ab jetzt automatisch.");
  await browser.close();
  process.exit(0);
})().catch((err) => {
  console.error(`login.js Fehler: ${err.message}`);
  process.exit(1);
});
