/* Diagnose: Ist das persistente Profil eingeloggt? Loggt URL + Cookie-NAMEN (keine Werte). */
const path = require("path");
const { launch, DIARY_URL } = require("./browser-session");

(async () => {
  const browser = await launch({ headless: true });
  try {
    const page = (await browser.pages())[0] ?? (await browser.newPage());
    await page.goto(DIARY_URL, { waitUntil: "networkidle2", timeout: 90_000 });
    await new Promise((r) => setTimeout(r, 2000));
    console.log("URL nach Diary-Aufruf:", page.url());
    console.log("Titel:", await page.title());
    const cookies = await page.browserContext().cookies();
    const mfp = cookies.filter((c) => c.domain.includes("myfitnesspal"));
    console.log(`Cookies (${mfp.length}):`, mfp.map((c) => `${c.domain}|${c.name}`).join(", "));
    const hasPwField = await page.evaluate(() => !!document.querySelector('input[type="password"]'));
    console.log("Passwort-Feld sichtbar:", hasPwField);
    await page.screenshot({ path: path.join(__dirname, "diagnose-profile.png") });
  } finally {
    await browser.close().catch(() => {});
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
