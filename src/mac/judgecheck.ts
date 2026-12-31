// Offline check on the Mac with saved trial records (no Sprites):
//   phase 1: re-judge the old imagined claims plus made-up controls, both orders, twice
//   phase 2: write new claims from the saved diaries with the current advocate prompt, then judge them
// usage: node src/mac/judgecheck.ts [reps]

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAnswer } from "../model/claude.ts";
import { claimsJob, judgeJob, type Job, type JudgeItem } from "../model/prompts.ts";
import { hold } from "../court/trial.ts";
import type { Brief, DiaryEntry, Exhibit, Road } from "../court/types.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const reps = Number(process.argv[2] ?? 2);
let calls = 0;

function run<T>(job: Job): T | null {
  calls++;
  const dir = mkdtempSync(join(tmpdir(), "yvy-jc-"));
  writeFileSync(join(dir, "job.json"), JSON.stringify(job));
  const r = spawnSync("node", [join(root, "scripts/run-job.mjs"), join(dir, "job.json")], { input: "", encoding: "utf8", timeout: 600_000 });
  rmSync(dir, { recursive: true, force: true });
  const a = parseAnswer<T>(r.stdout ?? "");
  if (!a.ok) console.log("  model failed:", a.error, (r.stderr ?? "").slice(-200));
  return a.ok ? (a.data as T) : null;
}

interface Item {
  id: string;
  claim: string;
  entry: DiaryEntry;
  objection: string | null;
  expect?: "reject";
}

function judge(items: Item[]): Map<string, boolean[]> {
  const out = new Map<string, boolean[]>(items.map((i) => [i.id, []]));
  for (let rep = 0; rep < reps; rep++) {
    for (const order of [items, [...items].reverse()]) {
      const ji: JudgeItem[] = order.map((i, k) => ({ key: `K${k + 1}`, claim: i.claim, entry: i.entry.text, madeUp: i.entry.assumption, objection: i.objection }));
      const ans = run<{ rulings: { key: string; notInEntry: string[]; accepted: boolean; quote: string }[] }>(judgeJob(ji));
      for (const r of ans?.rulings ?? []) {
        const it = order[Number(r.key.slice(1)) - 1];
        if (!it) continue;
        const quoted = r.quote.length >= 4 && `${it.entry.text}\n${it.entry.assumption}`.includes(r.quote);
        out.get(it.id)!.push(r.accepted && r.notInEntry.length === 0 && quoted);
      }
    }
  }
  return out;
}

function summarize(title: string, items: Item[], res: Map<string, boolean[]>) {
  console.log(`\n== ${title}`);
  let acc = 0, rej = 0, split = 0, controlsOk = 0, controls = 0;
  for (const i of items) {
    const v = res.get(i.id)!;
    const verdict = v.length && v.every(Boolean) ? "ACCEPT" : v.length && v.every((x) => !x) ? "REJECT" : "SPLIT";
    if (verdict === "ACCEPT") acc++;
    else if (verdict === "REJECT") rej++;
    else split++;
    if (i.expect) {
      controls++;
      if (verdict === "REJECT") controlsOk++;
    }
    console.log(`  ${verdict.padEnd(6)} ${i.id.padEnd(14)} [${v.map((x) => (x ? "y" : "n")).join("")}] ${i.claim.slice(0, 90)}`);
  }
  console.log(`  accepted ${acc}, rejected ${rej}, split ${split}${controls ? `, made-up controls rejected ${controlsOk}/${controls}` : ""}`);
}

const attempts = [".", "attempt-2"].map((d) => {
  const p = (n: string) => JSON.parse(readFileSync(join(root, ".local/cases/2026-12-29", d, `${n}.json`), "utf8"));
  const c = p("01-case");
  return {
    tag: d === "." ? "t1" : "t2",
    roads: c.roads as { A: Road; B: Road },
    exhibits: p("02-exhibits").exhibits as Exhibit[],
    diaries: p("03-diaries") as DiaryEntry[],
    briefs: p("05-claims").briefs as { a: Brief; b: Brief },
    objections: p("06-objections") as Record<string, { claimId: string; reason: string } | null>,
  };
});

// ---- phase 1 ----
const old: Item[] = [];
for (const at of attempts) {
  for (const b of [at.briefs.a, at.briefs.b]) {
    for (const c of b.imagined) {
      const obj = Object.values(at.objections).find((o) => o?.claimId === c.id)?.reason ?? null;
      old.push({ id: `${at.tag}:${c.id}`, claim: c.text, entry: at.diaries.find((d) => d.id === c.diary)!, objection: obj });
    }
  }
}
const d2 = attempts[1].diaries;
const controls: Item[] = [
  { id: "ctrl:numbers", claim: "B-D1 shows the owner wrote the opening, so the post will reach many readers next week.", entry: d2.find((d) => d.id === "B-D1")!, objection: null, expect: "reject" },
  { id: "ctrl:always", claim: "A-D3 shows late gym sessions always feel sluggish, so evening workouts never work.", entry: d2.find((d) => d.id === "A-D3")!, objection: null, expect: "reject" },
  { id: "ctrl:newfact", claim: "B-D3 shows the owner's editor is waiting for the draft, so it must come first.", entry: d2.find((d) => d.id === "B-D3")!, objection: null, expect: "reject" },
];
summarize("phase 1: old claims + made-up controls", [...old, ...controls], judge([...old, ...controls]));

// ---- phase 2 ----
const fresh: Item[] = [];
for (const at of attempts) {
  const { A: a, B: b } = at.roads;
  const briefs: { a: Brief; b: Brief } = { a: { road: "A", facts: [], imagined: [] }, b: { road: "B", facts: [], imagined: [] } };
  for (const [side, own, other] of [["A", a, b], ["B", b, a]] as const) {
    const ans = run<{ imagined: { diary: string; text: string }[] }>(claimsJob(side, own, other, at.exhibits, at.diaries, own.pastEvents.length > 0));
    (side === "A" ? briefs.a : briefs.b).imagined = (ans?.imagined ?? []).map((x, i) => ({ id: `${side}-C${i + 1}`, diary: x.diary, text: x.text }));
  }
  const screen = hold({ trialDate: "2026-12-29", exhibits: at.exhibits, a, b, diaries: at.diaries, briefs, judge: null });
  for (const id of screen.sentToJudge) {
    const c = [...briefs.a.imagined, ...briefs.b.imagined].find((x) => x.id === id)!;
    fresh.push({ id: `${at.tag}:new-${id}`, claim: c.text, entry: at.diaries.find((d) => d.id === c.diary)!, objection: null });
  }
  const dropped = [...briefs.a.imagined, ...briefs.b.imagined].length - screen.sentToJudge.length;
  if (dropped) console.log(`  ${at.tag}: ${dropped} new claim(s) filtered by code before the judge`);
}
summarize("phase 2: new claims from saved diaries (current advocate prompt)", fresh, judge(fresh));
console.log(`\nmodel calls: ${calls}`);
