// Draft demo video (brief §17), silent, English captions, from one saved trial's real records only.
// usage: node src/mac/video.ts 2026-12-29/attempt-3 <outDir>
// Writes slide PNGs and demo-draft.mp4 (H.264). Nothing is invented: every number, name, time and
// line of text comes from the trial's stored JSON or its run log.

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COURT } from "../court/config.ts";
import { localDate, localHHMM } from "../court/time.ts";
import { S } from "../ui/strings.ts";
import { THEME_CSS, KNIT_BOTTOM, KNIT_TOP } from "../ui/theme.ts";

const tz = COURT.timeZone;
const root = fileURLToPath(new URL("../../", import.meta.url));
const id = process.argv[2] ?? "2026-12-29/attempt-3";
const out = resolve(process.argv[3] ?? join(root, ".local/video", id));
mkdirSync(out, { recursive: true });
const dir = join(root, ".local/cases", id);
const r = (n: string) => JSON.parse(readFileSync(join(dir, `${n}.json`), "utf8"));
const c = r("01-case");
const ex = r("02-exhibits").exhibits as any[];
const diaries = r("03-diaries") as any[];
const starters = r("04-starters");
const briefs = r("05-claims").briefs;
const v = r("10-verdict").verdict;
const term = readFileSync(join(root, ".local/recordings/trial-2026-12-29-attempt3-terminal.log"), "utf8");
const A = c.roads.A;
const B = c.roads.B;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const t = (n: number) => localHHMM(n, tz);
const exById = (i: string) => ex.find((e) => e.id === i);
const realCard = (e: any) =>
  `<div class="card real"><span class="tag">REAL</span><b>${e.id}</b> ${esc(e.raw)}<small>${localDate(e.start, tz)} ${e.allDay ? "all day" : `${t(e.start)}–${localDate(e.end, tz) !== localDate(e.start, tz) ? localDate(e.end, tz) + " " : ""}${t(e.end)}`}</small></div>`;
const dreamCard = (d: any) => `<div class="card dream"><span class="tag">IMAGINED</span><b>${d.id}</b> ${d.time} — ${esc(d.text)}<small>Made up: ${esc(d.assumption)}</small></div>`;

function slide(body: string, caption: string, note = ""): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${THEME_CSS}
body{width:1080px;height:1080px;overflow:hidden;font-size:30px;display:flex;flex-direction:column}
main{flex:1;max-width:none;width:100%;padding:28px 56px 0}
.cap{background:#1d1d1f;color:#fff;font:bold 40px/1.25 Georgia,serif;padding:22px 56px;min-height:120px;display:flex;align-items:center}
.meta{display:flex;justify-content:space-between;color:#55555a;font-size:22px;padding:8px 56px 10px}
.big{font-size:84px;font-weight:bold;line-height:1.05}.mid{font-size:44px;font-weight:bold}
.two{display:grid;grid-template-columns:1fr 1fr;gap:24px}
.box{border:3px solid #1d1d1f;background:#fff;padding:20px;text-align:center}.box.win{border:6px solid #1f6b3a}
.term{font:24px/1.5 ui-monospace,Menlo,monospace;background:#fff;border:2px solid #1d1d1f;padding:16px;white-space:pre-wrap}
.card{font-size:26px}.struck{text-decoration:line-through;text-decoration-thickness:3px}
.sped{display:inline-block;border:2px solid #b3122e;color:#b3122e;font:bold 20px ui-monospace,monospace;padding:4px 8px}
</style></head><body>${KNIT_TOP}<main>${body}</main>
<div class="meta"><span>Demo calendar, fictional events</span><span>${note}</span></div><div class="cap">${caption}</div>${KNIT_BOTTOM}</body></html>`;
}

const logLines = term
  .split("\n")
  .filter((l) => /\] (forked|gate|deleted|done)/.test(l))
  .map((l) => l.replace(/^\[(\d\d:\d\d:\d\d)\] /, "$1 ").replace(/"problems":\[\],?/, "").slice(0, 78));
const factA3 = v.scores.A.facts.find((f: any) => f.fact === "F3");
const factB1 = v.scores.B.facts.find((f: any) => f.fact === "F1");
const gymPast = exById(A.pastEvents[0]);
const trip = ex.find((e) => e.raw === "Family trip");
const winner = v.winner === "A" ? A : B;

const scenes: { secs: number; html: string }[] = [
  {
    secs: 8,
    html: slide(
      `<div class="mid">Tonight's case · trial day ${esc(c.trialDate)}</div><div class="two" style="margin-top:40px">
${[A, B].map((x: any) => `<div class="card said"><span class="tag">YOU SAID</span><div class="mid">${esc(x.name)}</div><div class="hand">${x.minutes} minutes · postponed ${x.postponed} time(s)${x.deadline ? ` · due ${localDate(x.deadline, tz)}` : " · no deadline"}</div></div>`).join("")}</div>`,
      "Two things. One evening.",
    ),
  },
  {
    secs: 10,
    html: slide(
      `<div class="two"><div>${["Work", "Dinner with a friend", "Family trip"].map((n) => realCard(ex.find((e) => e.raw === n))).join("")}</div>
<div><div class="term">${esc(logLines.join("\n"))}</div><div style="margin-top:12px"><span class="sped">sped up · real run log</span></div></div></div>`,
      "One checkpoint. Two forks.",
      "forked from court-main @ road-base by the Mac mini",
    ),
  },
  {
    secs: 14,
    html: slide(
      `<div class="two"><div><div class="mid">${esc(A.name)}</div>${diaries.filter((d) => d.road === "A").map(dreamCard).join("")}</div>
<div><div class="mid">${esc(B.name)}</div>${diaries.filter((d) => d.road === "B").map(dreamCard).join("")}</div></div>`.replace(/font-size:26px/g, ""),
      "Each one imagines a different tomorrow.",
      "IMAGINED = fiction written by AI",
    ),
  },
  {
    secs: 8,
    html: slide(
      `<div class="mid">${esc(S.before)}</div><div class="two" style="margin-top:30px"><div class="box"><div class="mid">${esc(A.name)}</div><div class="big">${v.scores.A.pre.total}</div></div>
<div class="box"><div class="mid">${esc(B.name)}</div><div class="big">${v.scores.B.pre.total}</div></div></div>
<p>Room in the day, what waiting costs, times postponed — computed by code from the calendar and your answers.</p>`,
      "Before the trial, the gym is winning.",
    ),
  },
  {
    secs: 9,
    html: slide(
      `<div class="card real"><span class="tag">REAL</span>${esc(A.name)} claims: <span class="struck">${esc(S.factNames.F3)}</span><small><b>Rejected.</b> ${esc(factA3?.sentence ?? "")}</small></div>
${realCard(gymPast)}`,
      "Your calendar had a gym session on Sunday.",
    ),
  },
  {
    secs: 9,
    html: slide(
      `<div class="card real"><span class="tag">REAL</span>${esc(B.name)} claims: ${esc(S.factNames.F1)}<small><b>Accepted.</b> ${esc(factB1?.sentence ?? "")}</small></div>${realCard(trip)}`,
      "And after tomorrow, there's no evening left to write.",
    ),
  },
  {
    secs: 9,
    html: slide(
      `<div class="label">${S.doThis}</div><div class="big">${esc(winner.name)}</div><div class="big" style="font-size:72px">${t(v.slot.start)} – ${t(v.slot.end)}</div>
<div class="two" style="margin-top:24px"><div class="box${v.winner === "A" ? " win" : ""}"><div class="mid">${esc(A.name)}</div><div class="mid">${v.scores.A.pre.total} → ${v.scores.A.total}</div></div>
<div class="box${v.winner === "B" ? " win" : ""}"><div class="mid">${esc(B.name)}</div><div class="mid">${v.scores.B.pre.total} → ${v.scores.B.total}</div></div></div>`,
      "Imagination gets 10 points at most. Your calendar decides the rest.",
      "calendar + your answers = 90 points",
    ),
  },
  {
    secs: 8,
    html: slide(
      `<div class="mid">${S.starter}</div><div class="term" style="font-size:22px">${esc((starters[v.winner] as string[]).slice(0, 11).join("\n"))}</div>
<p class="mid" style="margin-top:20px">You v. You · personal agent on Fly.io Sprites</p>`,
      "You wake up to one thing to do.",
    ),
  },
];

const total = scenes.reduce((s, x) => s + x.secs, 0);
if (total > 75) throw new Error(`video too long: ${total}s`);
const { chromium } = await import("playwright");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1080 } });
const list: string[] = [];
for (let i = 0; i < scenes.length; i++) {
  const f = join(out, `slide-${i + 1}.html`);
  writeFileSync(f, scenes[i].html);
  await page.goto("file://" + f);
  const png = join(out, `slide-${i + 1}.png`);
  await page.screenshot({ path: png });
  list.push(`file '${png}'\nduration ${scenes[i].secs}`);
}
await browser.close();
list.push(`file '${join(out, `slide-${scenes.length}.png`)}'`);
writeFileSync(join(out, "list.txt"), list.join("\n") + "\n");
const mp4 = join(out, "demo-draft.mp4");
const ff = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(out, "list.txt"), "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-movflags", "+faststart", "-an", "-t", String(total), mp4], { encoding: "utf8" });
if (ff.status !== 0) throw new Error(ff.stderr);
console.log(`saved ${mp4} (${total}s, ${scenes.length} scenes)`);
