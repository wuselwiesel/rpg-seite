// „+ Kapitel oder neue Szene“: am Handy nicht dauerhaft, sondern erst nach Antippen einer Nachricht; mit Maus beim Überfahren.
import { chromium } from "playwright-core";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./build.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ["--no-sandbox"] });
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(ok ? "OK  " : "FAIL", name, extra); };
const errors = [];
const line = (page) => page.getByRole("button", { name: "+ Kapitel, Ankündigung oder Szene" });
const menu = (page) => page.getByRole("menu", { name: "Kapitel, Ankündigung oder Szene" });

// Handy
{
  const page = await (await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true })).newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("file://" + path.join(here, ".build", "index.html"));
  await page.waitForTimeout(400);
  check("Handy: Linie ist anfangs nicht zu sehen", !(await line(page).isVisible()));
  await page.locator("#beitrag-e1").tap();
  await page.waitForTimeout(150);
  check("Handy: nach Antippen der Nachricht erscheint sie", await line(page).isVisible());
  await page.screenshot({ path: path.join(here, ".build/handy-angetippt.png") });
  await page.locator("#daneben").tap();
  await page.waitForTimeout(150);
  check("Handy: Tippen daneben blendet sie wieder aus", !(await line(page).isVisible()));
  await page.locator("#beitrag-e1").tap();
  await page.waitForTimeout(150);
  await line(page).tap();
  await page.waitForTimeout(150);
  check("Handy: Antippen der Linie öffnet das Menü", await menu(page).isVisible());
  check("Handy: Linie bleibt bei offenem Menü", await line(page).isVisible());
  await page.locator("#daneben").tap();
  await page.waitForTimeout(150);
  check("Handy: Menü bleibt offen, Linie auch", (await menu(page).isVisible()) && (await line(page).isVisible()));
  await line(page).tap();
  await page.waitForTimeout(150);
  check("Handy: zweites Antippen schließt Menü und Linie", !(await menu(page).isVisible()) && !(await line(page).isVisible()));
  await page.screenshot({ path: path.join(here, ".build/handy.png") });
}
// Laptop
{
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("file://" + path.join(here, ".build", "index.html"));
  await page.waitForTimeout(400);
  const op = () => line(page).evaluate((e) => getComputedStyle(e).opacity);
  check("Laptop: Linie anfangs unsichtbar", (await op()) === "0");
  await line(page).hover();
  await page.waitForTimeout(300);
  check("Laptop: beim Überfahren sichtbar", (await op()) === "1");
  await line(page).click();
  check("Laptop: Klick öffnet das Menü", await menu(page).isVisible());
}
check("keine Seitenfehler", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(results.every(Boolean) ? 0 : 1);
