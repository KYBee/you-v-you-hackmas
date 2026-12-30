// Screenshots of a page: 390px phone (first screen), desktop, and the case file in grayscale.
// Also checks that the task, its times and both scores fit the first phone screen.
// usage: node scripts/shoot.mjs <page.html> <outDir> [--intake]
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
const [file, out, mode] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const url = file.startsWith("http") ? file : "file://" + resolve(file);
const browser = await chromium.launch();
const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await phone.goto(url);
await phone.screenshot({ path: join(out, "phone-390.png") });
if (mode !== "--intake") {
  const fold = await phone.evaluate(() => {
    const b = (s) => document.querySelector(s)?.getBoundingClientRect().bottom ?? Infinity;
    return { task: b(".task"), when: b(".when"), board: b(".board"), viewport: innerHeight, scrollW: document.documentElement.scrollWidth };
  });
  console.log("first screen (px):", JSON.stringify(fold), fold.board <= fold.viewport && fold.scrollW <= 390 ? "FITS" : "DOES NOT FIT");
  await phone.click("summary");
  await phone.emulateMedia({ colorScheme: "light" });
  await phone.addStyleTag({ content: "html{filter:grayscale(1)}" });
  const cf = await phone.$("details");
  await cf.screenshot({ path: join(out, "phone-casefile-grayscale.png") });
}
const desk = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
await desk.goto(url);
await desk.screenshot({ path: join(out, "desktop.png") });
await browser.close();
console.log("saved to", out);
