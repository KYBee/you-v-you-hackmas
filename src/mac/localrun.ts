// Brief §9 example with every model call, on the Mac only (no Sprites, court-main stays asleep).
// Checks the answer shapes (§6) and the banned items (§6-4): names, money, statistics,
// quotes of other people, digits, a moment bad for its own road.
// usage: node src/mac/localrun.ts

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAnswer } from "../model/claude.ts";
import { claimsJob, diaryJob, intakeJob, judgeJob, objectionJob, reasonsJob, starterJob, type Job } from "../model/prompts.ts";
import { reasonsOk, toDiary } from "../model/validate.ts";
import { hold } from "../court/trial.ts";
import type { Brief, DiaryEntry, Exhibit, Road } from "../court/types.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const saved = (n: string) => JSON.parse(readFileSync(join(root, ".local/cases/2026-12-29/attempt-2", `${n}.json`), "utf8"));
const roads = saved("01-case").roads as { A: Road; B: Road };
const exhibits = saved("02-exhibits").exhibits as Exhibit[];
const { A: a, B: b } = roads;
let calls = 0;
const problems: string[] = [];

function run<T>(label: string, job: Job, check?: (d: any) => T): T | null {
  for (let attempt = 1; attempt <= 2; attempt++) {
    calls++;
    const dir = mkdtempSync(join(tmpdir(), "yvy-local-"));
    writeFileSync(join(dir, "job.json"), JSON.stringify(job));
    const r = spawnSync("node", [join(root, "scripts/run-job.mjs"), join(dir, "job.json")], { input: "", encoding: "utf8", timeout: 600_000 });
    rmSync(dir, { recursive: true, force: true });
    const ans = parseAnswer<any>(r.stdout ?? "");
    if (!ans.ok) {
      console.log(`  ${label} attempt ${attempt}: ${ans.error}`);
      continue;
    }
    try {
      const out = check ? check(ans.data) : (ans.data as T);
      console.log(`ok ${label}`);
      return out;
    } catch (e) {
      console.log(`  ${label} attempt ${attempt} bad shape: ${String(e).slice(0, 120)}`);
    }
  }
  problems.push(`${label}: no valid answer`);
  return null;
}

const BANNED = [
  { name: "money", re: /[$€£₩]|\b(dollars?|won|euros?|price|cost \d)/i },
  { name: "statistics", re: /\b(percent|%|statistics?|survey|studies show)\b/i },
  { name: "quotes", re: /["“”]|\bsaid\b|\btold\b/i },
  { name: "digits", re: /\d/ },
];
const knownWords = new Set(
  [...exhibits.map((e) => e.raw), a.name, b.name, "Gym", "Blog", "Work", "Before", "After", "Back", "Home", "Over", "Tired", "Leaving", "The", "A", "An", "On", "At", "In", "With", "Dinner", "Year", "End", "Family"]
    .join(" ")
    .split(/\W+/),
);
function scan(label: string, raw: string, allowDigits = false) {
  const text = raw.replace(/\b(?:[AB]-[DC]\d+|E\d+|F[123])\b/g, "");
  for (const b of BANNED) if (!(allowDigits && b.name === "digits") && b.re.test(text)) problems.push(`${label}: ${b.name} in "${text.slice(0, 80)}"`);
  const caps = (text.match(/(?<![.!?]\s|^)\b[A-Z][a-z]{2,}\b/g) ?? []).filter((w) => !knownWords.has(w));
  if (caps.length) problems.push(`${label}: possible invented name(s) ${caps.join(", ")}`);
}

const intake = run<any>("intake", intakeJob(a, b, ""));
if (intake?.decision !== "accept") problems.push(`intake: ${intake?.decision}`);

const diaries: DiaryEntry[] = [];
for (const [side, own, other] of [["A", a, b], ["B", b, a]] as const) {
  const d = run<DiaryEntry[]>(`diary-${side}`, diaryJob(side, "2026-12-29", own, other, exhibits, ""), (x) => toDiary(side, x));
  if (d) {
    diaries.push(...d);
    for (const m of d) scan(m.id, `${m.text} ${m.assumption}`);
  }
}
const starters: Record<string, string[]> = {};
for (const [side, own] of [["A", a], ["B", b]] as const) {
  const s = run<{ lines: string[] }>(`starter-${side}`, starterJob(side, own, exhibits));
  starters[side] = s?.lines ?? [];
  if (s && s.lines.length > 30) problems.push(`starter-${side}: more than 30 lines`);
}
const briefs: { a: Brief; b: Brief } = { a: { road: "A", facts: [], imagined: [] }, b: { road: "B", facts: [], imagined: [] } };
for (const [side, own, other] of [["A", a, b], ["B", b, a]] as const) {
  const c = run<any>(`claims-${side}`, claimsJob(side, own, other, exhibits, diaries, own.pastEvents.length > 0));
  const br = side === "A" ? briefs.a : briefs.b;
  br.facts = (c?.facts ?? []).map((f: any) => f.id);
  br.imagined = (c?.imagined ?? []).map((x: any, i: number) => ({ id: `${side}-C${i + 1}`, diary: x.diary, text: x.text }));
  for (const im of br.imagined) scan(im.id, im.text);
}
const objections: Record<string, { claimId: string; reason: string } | null> = {};
for (const [side, own] of [["A", a], ["B", b]] as const) {
  const theirs = (side === "A" ? briefs.b : briefs.a).imagined;
  const o = run<{ claimId: string; reason: string }>(`objection-${side}`, objectionJob(side, own, theirs, diaries));
  objections[side] = o?.claimId ? o : null;
}

const base = { trialDate: "2026-12-29", exhibits, a, b, diaries, briefs, judge: null };
const sent = hold(base).sentToJudge;
const all = [...briefs.a.imagined, ...briefs.b.imagined];
const rounds: Record<1 | 2, any[]> = { 1: [], 2: [] };
for (const round of [1, 2] as const) {
  const order = round === 1 ? sent : [...sent].reverse();
  const items = order.map((id, i) => {
    const c = all.find((x) => x.id === id)!;
    const d = diaries.find((x) => x.id === c.diary)!;
    return { key: `K${i + 1}`, claim: c.text, entry: d.text, madeUp: d.assumption, objection: Object.values(objections).find((o) => o?.claimId === id)?.reason ?? null };
  });
  const j = run<any>(`judge-${round}`, judgeJob(items));
  rounds[round] = (j?.rulings ?? []).map((r: any) => ({ claimId: order[Number(r.key.slice(1)) - 1], accepted: r.accepted && r.notInEntry.length === 0, quote: r.quote, reason: r.reason }));
}
const v = hold({ ...base, judge: (_ids, round) => rounds[round] }).verdict;
const facts = `Winner: ${v.winner}. Before ${v.scores.A.pre.total} and ${v.scores.B.pre.total}; after ${v.scores.A.total} and ${v.scores.B.total}.`;
const reasons = run<{ sentences: string[] }>("reasons", reasonsJob(facts));
if (reasons && !reasonsOk(reasons.sentences, facts)) problems.push("reasons: added numbers (template would be used)");

console.log("\n== result");
console.log({ before: [v.scores.A.pre.total, v.scores.B.pre.total], facts: [v.scores.A.factPoints, v.scores.B.factPoints], imagined: [v.scores.A.imaginedPoints, v.scores.B.imaginedPoints], after: [v.scores.A.total, v.scores.B.total], winner: v.winner });
console.log("imagined claims:", [...v.scores.A.imagined, ...v.scores.B.imagined].map((r) => `${r.claimId} ${r.points}${r.heard ? "" : " (filtered)"}`).join(", "));
console.log(`calls: ${calls} (normal 12, cap 18)`);
console.log(problems.length ? `problems:\n  ${problems.join("\n  ")}` : "problems: none");
