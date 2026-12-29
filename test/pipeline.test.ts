// Brief §10 failure rows with fake answers: no Sprites, no model.

import { test } from "node:test";
import assert from "node:assert/strict";
import { EXAMPLE_CASE, runTrial, type Deps, type RunOut } from "../src/night/pipeline.ts";
import type { Job } from "../src/model/prompts.ts";
import type { CalendarEntry } from "../src/calendar/ical.ts";
import { S } from "../src/ui/strings.ts";
import { exhibits } from "./fixtures/example9.ts";

const entries: CalendarEntry[] = exhibits()
  .filter((e) => e.kind === "calendar")
  .map((e: any) => ({ uid: e.id, raw: e.raw, start: e.start, end: e.end, allDay: e.allDay, busy: e.allDay ? false : e.busy, status: e.status }));

const ok = (data: unknown): RunOut => ({ code: 0, stdout: JSON.stringify({ type: "result", is_error: false, structured_output: data }), stderr: "" });
const fail: RunOut = { code: 1, stdout: JSON.stringify({ type: "result", is_error: true, subtype: "error_during_execution" }), stderr: "boom" };

const DIARY: Record<string, any> = {
  A: { moments: [
    { time: "20:15", text: "Right after dinner, off to the gym.", exhibits: ["E2"], assumption: "energy to move right away" },
    { time: "21:55", text: "Body feels great, but the draft file stayed closed.", exhibits: ["E2"], assumption: "no energy left to write" },
    { time: "22:20", text: "Next to the trip bag, thinking about the unwritten post.", exhibits: ["E5", "E6"], assumption: "thinking about it" },
  ] },
  B: { moments: [
    { time: "20:15", text: "Back home, sitting at the desk.", exhibits: ["E2"], assumption: "sat down right away" },
    { time: "21:10", text: "After a full workday, stuck at the second paragraph.", exhibits: ["E1", "E2"], assumption: "tired, so stuck" },
    { time: "22:15", text: "A rough but finished draft exists.", exhibits: ["E6"], assumption: "finished in time" },
  ] },
};

function fakeModel(job: Job): RunOut {
  const side = /road A\b|road A\./.test(job.system) || /road A /.test(job.system) ? "A" : "B";
  if (job.system.includes("screen requests")) return ok({ decision: "accept", selfHarmSignal: false });
  if (job.system.includes("lives through")) return ok(DIARY[side]);
  if (job.system.includes("first ten minutes")) return ok({ lines: ["Open the file.", "Write one line.", "Stop at ten minutes."] });
  if (job.prompt.startsWith("Build your case"))
    return ok(side === "A"
      ? { facts: [{ id: "F3", note: "" }], imagined: [{ diary: "B-D2", text: "B-D2 shows writing stuck after work, so it may stall that evening." }] }
      : { facts: [{ id: "F1", note: "" }, { id: "F2", note: "" }], imagined: [{ diary: "A-D3", text: "A-D3 shows the unwritten post on the owner's mind, so it may linger." }] });
  if (job.system.includes("may object")) return ok({ claimId: "", reason: "" });
  if (job.system.includes("judge of imagined claims")) {
    const keys = [...job.prompt.matchAll(/^(K\d+)\nClaim: .*\nEntry: (.*)$/gm)];
    return ok({ rulings: keys.map((k) => ({ key: k[1], notInEntry: [], accepted: true, quote: k[2].slice(0, 12), reason: "ok" })) });
  }
  if (job.system.includes("three-sentence")) return ok({ sentences: ["Blog draft wins tonight.", "The deadline leaves no other evening.", "The gym can wait."] });
  throw new Error("unknown job");
}

function makeDeps(over: Partial<Deps> & { failRoad?: string; failJudge?: boolean; failCalendar?: boolean } = {}) {
  const rec = { prepared: [] as string[], destroyed: [] as string[], sleeps: [] as number[], pages: [] as string[], saved: [] as string[], calendarReads: 0 };
  const deps: Deps = {
    async readCalendar() {
      rec.calendarReads++;
      if (over.failCalendar) throw new Error("gateway answered 502");
      return entries;
    },
    async courtAsk(job) {
      if (over.failJudge && job.system.includes("judge of imagined claims")) return fail;
      return fakeModel(job);
    },
    async prepareRoad(n) {
      rec.prepared.push(n);
    },
    async roadJob(n, job) {
      if (over.failRoad && n.startsWith(over.failRoad)) return fail;
      return fakeModel(job);
    },
    async destroyRoad(n) {
      rec.destroyed.push(n);
      return true;
    },
    async save(name) {
      rec.saved.push(name);
    },
    async writePage(html) {
      rec.pages.push(html);
    },
    async sleep(ms) {
      rec.sleeps.push(ms);
    },
    log() {},
    ...over,
  };
  return { deps, rec };
}

test("normal run with fake answers: full verdict, 12 calls, both roads deleted", async () => {
  const { deps, rec } = makeDeps();
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.outcome, "verdict");
  assert.equal(r.method, "full");
  assert.equal(r.calls, 12);
  assert.deepEqual(r.before, [24, 20]);
  assert.deepEqual(r.after, [29, 50]);
  assert.equal(r.winner, "Blog draft");
  assert.deepEqual(rec.destroyed.sort(), rec.prepared.sort());
  assert.equal(rec.prepared.length, 2);
  assert.ok(!rec.pages[0].includes(S.summary));
});

test("§10 calendar: 3 reads 5 minutes apart, then an adjourned page; no road is forked", async () => {
  const { deps, rec } = makeDeps({ failCalendar: true });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.outcome, "adjourned-calendar");
  assert.equal(rec.calendarReads, 3);
  assert.deepEqual(rec.sleeps, [300_000, 300_000]);
  assert.equal(rec.prepared.length, 0);
  assert.ok(rec.pages[0].includes(S.calendarUnreadable));
  assert.ok(!rec.pages[0].includes("Do this:"));
});

test("§10 one road fails twice: summary judgment on the 60 points, notice shown, both roads deleted", async () => {
  const { deps, rec } = makeDeps({ failRoad: "road-a" });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.method, "summary");
  assert.deepEqual(r.after, r.before); // only the 60 points
  assert.equal(r.winner, "Gym"); // 24 vs 20: within 5, the shorter task
  assert.ok(r.notices.includes(S.summary));
  assert.ok(rec.pages[0].includes(S.summary));
  assert.deepEqual(rec.destroyed.sort(), rec.prepared.sort());
});

test("§10 judge fails twice: imagined points 0 for both, facts stay, notice shown, roads deleted", async () => {
  const { deps, rec } = makeDeps({ failJudge: true });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.outcome, "verdict");
  assert.deepEqual(r.after, [24, 45]); // A: 24 + 0; B: 20 + 25 facts + 0 imagined
  assert.equal(r.winner, "Blog draft");
  assert.ok(r.notices.includes(S.judgeFailed));
  assert.ok(rec.pages[0].includes(S.judgeFailed));
  assert.deepEqual(rec.destroyed.sort(), rec.prepared.sort());
});

test("a road that fails to fork is still deleted and the case falls back to summary", async () => {
  const { deps, rec } = makeDeps({
    async prepareRoad(n) {
      if (n.startsWith("road-b")) throw new Error("fork failed");
    },
  });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.method, "summary");
  assert.equal(Object.keys(r.roadsDeleted).length, 2);
  void rec;
});
