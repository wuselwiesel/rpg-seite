// Kapitelstreifen: bleibt oben stehen, zeigt das Kapitel, in dem man liest, öffnet eine Liste; ein Klick führt zum Kapitel. Kapitel lassen sich einklappen, Links auf Beiträge klappen auf.
import { chromium } from "playwright-core";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./build.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ["--no-sandbox"] });
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(ok ? "OK  " : "FAIL", name, extra); };
const errors = [];

for (const [w, h, label] of [[1280, 700, "Laptop"], [375, 740, "Handy"]]) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500 })).newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("file://" + path.join(here, ".build", "index.html"));
  await page.waitForTimeout(300);
  const strip = page.getByRole("navigation", { name: "Kapitel" }).getByRole("button");
  check(`${label}: Streifen zeigt Kapitel 1`, (await strip.innerText()).includes("Anfang"));
  check(`${label}: Kapitel 1 und 2 sind eingeklappt`, !(await page.locator("#beitrag-a0").isVisible()) && !(await page.locator("#beitrag-b0").isVisible()));
  check(`${label}: letztes Kapitel ist offen`, await page.locator("#beitrag-c0").isVisible());
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  check(`${label}: unten zeigt der Streifen Kapitel 3`, (await strip.innerText()).includes("Die Party"));
  const top = await strip.evaluate((e) => Math.round(e.getBoundingClientRect().top));
  check(`${label}: Streifen bleibt oben im Bild`, top >= 0 && top < 80, `top=${top}`);
  await strip.click();
  const items = page.locator('ul a[href^="#kapitel-"]');
  check(`${label}: Liste mit 3 Kapiteln`, (await items.count()) === 3);
  await items.nth(1).click();
  await page.waitForTimeout(1200);
  const kTop = await page.locator("#kapitel-1").evaluate((e) => Math.round(e.getBoundingClientRect().top));
  check(`${label}: Sprung zu Kapitel 2`, kTop >= 0 && kTop < h, `top=${kTop}`);
  check(`${label}: Liste schließt nach dem Klick`, (await page.locator("ul a[href^='#kapitel-']").count()) === 0);
  check(`${label}: Streifen zeigt nun Kapitel 2`, (await strip.innerText()).includes("Der Geburtstag"));
  await page.getByRole("button", { name: /6 Beiträge einblenden/ }).nth(1).click();
  check(`${label}: Aufklappen zeigt die Beiträge`, await page.locator("#beitrag-b0").isVisible());
  await page.getByRole("button", { name: /^6 Beiträge$/ }).first().click();
  check(`${label}: Einklappen blendet sie wieder aus`, !(await page.locator("#beitrag-b0").isVisible()));
  check(`${label}: kein seitliches Scrollen`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(here, `.build/${label}.png`) });
}
check("keine Konsolenfehler", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(results.every(Boolean) ? 0 : 1);
