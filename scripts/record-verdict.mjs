// Records a short silent video of a verdict page: verdict, score table, then the case file.
// usage: node scripts/record-verdict.mjs <verdict.html> <outDir>
import { chromium } from "playwright";
import { mkdirSync, renameSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
const [file, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, recordVideo: { dir: out, size: { width: 900, height: 900 } } });
const page = await ctx.newPage();
await page.goto("file://" + resolve(file));
await page.waitForTimeout(3500);
await page.screenshot({ path: join(out, "verdict.png"), fullPage: false });
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 250); await page.waitForTimeout(900); }
await page.click("summary");
await page.waitForTimeout(800);
for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(800); }
await page.screenshot({ path: join(out, "case-file.png"), fullPage: true });
await ctx.close(); await browser.close();
const vid = readdirSync(out).find((f) => f.endsWith(".webm") && !f.startsWith("verdict"));
if (vid) renameSync(join(out, vid), join(out, "verdict-walkthrough.webm"));
console.log("saved", readdirSync(out));
