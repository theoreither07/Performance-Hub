/**
 * Hintergrund-Cookie-Refresh: `node refresh-cookies.js` (laeuft headless).
 *
 * Wird von scripts/run-mfp-sync.ps1 VOR sync.py aufgerufen:
 *  1. Oeffnet das Diary im persistenten (eingeloggten) Chrome-Profil.
 *  2. MFP/Cloudflare minten dabei frische Session-Cookies ins Profil.
 *  3. Exportiert sie nach cookies.txt (Netscape-Format) fuer sync.py.
 *
 * Exit-Codes:
 *  0 = Cookies frisch exportiert, sync.py kann laufen
 *  3 = Profil ist nicht (mehr) eingeloggt -> einmalig `npm run login` noetig
 *  1 = unerwarteter Fehler (Netz, Chrome, ...)
 */
const { launch, hardenPage, isLoggedIn, exportCookies, DIARY_URL } = require("./browser-session");

(async () => {
  const browser = await launch({ headless: true });
  try {
    const page = (await browser.pages())[0] ?? (await browser.newPage());
    await hardenPage(page);
    await page.goto(DIARY_URL, { waitUntil: "networkidle2", timeout: 90_000 });

    // Cloudflare-Challenge ggf. kurz abwarten (laeuft im echten Profil meist still durch)
    for (let i = 0; i < 10 && /challenge|just a moment/i.test(await page.title()); i++) {
      await new Promise((r) => setTimeout(r, 2000));
    }

    if (!(await isLoggedIn(page))) {
      console.error(
        "[mfp-refresh] Browser-Profil ist nicht eingeloggt. Einmalig ausfuehren: " +
          "cd mfp-sync && npm run login",
      );
      process.exit(3);
    }

    const n = await exportCookies(page);
    console.log(`[mfp-refresh] ${n} frische Cookies nach cookies.txt exportiert.`);
    process.exit(0);
  } finally {
    await browser.close().catch(() => {});
  }
})().catch((err) => {
  console.error(`[mfp-refresh] Fehler: ${err.message}`);
  process.exit(1);
});
