// Brief §10 failure rows with fake answers: no Sprites, no model.

import { test } from "node:test";
import assert from "node:assert/strict";
import { EXAMPLE_CASE, runTrial } from "../src/night/pipeline.ts";
import type { CalendarEntry } from "../src/calendar/ical.ts";
import { S } from "../src/ui/strings.ts";
import { exhibits } from "./fixtures/example9.ts";

const entries: CalendarEntry[] = exhibits()
  .filter((e) => e.kind === "calendar")
  .map((e: any) => ({ uid: e.id, raw: e.raw, start: e.start, end: e.end, allDay: e.allDay, busy: e.allDay ? false : e.busy, status: e.status }));

import { makeDeps as baseDeps } from "./pipeline-fakes.ts";
const makeDeps = (over: Parameters<typeof baseDeps>[1] = {}) => baseDeps(entries, over);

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

test("§10 / test 18 through the real path: dinner (E2) vanishes in the morning, everything is recomputed", async () => {
  const morning = entries.filter((e) => e.raw !== "Dinner with a friend");
  const { deps, rec } = makeDeps({ morning });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.deepEqual(r.before, [30, 32]);
  assert.deepEqual(r.after, [30, 62]);
  assert.equal(r.winner, "Blog draft");
  assert.ok(r.notices.includes(S.changedOvernight));
  assert.match(rec.pages[0], /18:15 – 20:15/);
});

test("a late fork that finishes after the other one failed is still deleted", async () => {
  const done: string[] = [];
  const { deps, rec } = makeDeps({
    async prepareRoad(n) {
      if (n.startsWith("road-b")) throw new Error("fork failed");
      await new Promise((r) => setTimeout(r, 30));
      done.push(n);
    },
  });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.method, "summary");
  assert.ok(done.includes("road-a-2026-12-29-9"));
  assert.deepEqual(rec.destroyed.sort(), ["road-a-2026-12-29-9", "road-b-2026-12-29-9"]);
});

test("a judge answer with the wrong shape counts as a failed judge, not a crash", async () => {
  const { deps } = makeDeps({
    async courtAsk(job) {
      if (job.system.includes("judge of imagined claims")) return { code: 0, stdout: JSON.stringify({ is_error: false, structured_output: {} }), stderr: "" };
      const { fakeModel } = await import("./pipeline-fakes.ts");
      return fakeModel(job);
    },
  });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.ok(r.notices.includes(S.judgeFailed));
  assert.deepEqual(r.after, [24, 45]);
});

test("reasons that name the loser as winner or add facts with numbers are replaced by the template", async () => {
  const { reasonsOk } = await import("../src/model/validate.ts");
  const facts = "Winner: Blog draft at 2026-12-29 20:15-22:15. Before: Gym 24, Blog draft 20.";
  assert.equal(reasonsOk(["Gym wins.", "The owner injured their knee.", "The blog is finished."], facts, "Blog draft", "Gym"), false);
  assert.equal(reasonsOk(["Blog draft wins tonight.", "It had 400 readers.", "Ok."], facts, "Blog draft", "Gym"), false);
  assert.equal(reasonsOk(["Blog draft takes 20:15.", "The deadline leaves no other evening.", "Gym can wait."], facts, "Blog draft", "Gym"), true);
  // A loser's name inside the winner's name is not "the loser wins"; the other way round it still is.
  assert.equal(reasonsOk(["Morning Gym wins the slot.", "It fits.", "Gym can wait."], "", "Morning Gym", "Gym"), true);
  assert.equal(reasonsOk(["Gym takes it.", "Gym class wins.", "Ok."], "", "Gym", "Gym class"), false);
});

test("a deadline event that moves overnight moves the deadline: the blog's wait score uses the new day", async () => {
  const day = 86_400_000;
  const morning = entries.map((e) => (e.raw === "Blog post due" ? { ...e, start: e.start - 3 * day, end: e.end - 3 * day } : e));
  const { deps } = makeDeps({ morning });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.outcome, "verdict");
  assert.deepEqual(r.before, [24, 28]); // due 12-30 instead of 01-02: waiting costs 20, not 12
});

test("a road fails and neither task fits: the 15-minute ruling keeps its method and its notice", async () => {
  const long = { ...EXAMPLE_CASE, roads: { A: { ...EXAMPLE_CASE.roads.A, minutes: 180 }, B: { ...EXAMPLE_CASE.roads.B, minutes: 180 } } };
  const { deps, rec } = makeDeps({ failRoad: "road-a" });
  const r = await runTrial(deps, { caseInput: long, attempt: 9 });
  assert.equal(r.method, "short");
  assert.ok(rec.pages[0].includes(S.short));
  assert.ok(rec.pages[0].includes(S.summary));
});

test("an event picked at intake is gone by the night run: the court adjourns and forks nothing", async () => {
  const gone = entries.filter((e) => e.raw !== "Blog post due");
  const { deps, rec } = baseDeps(gone);
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.outcome, "adjourned-picked-event");
  assert.equal(rec.prepared.length, 0);
  assert.ok(rec.pages[0].includes(S.pickedEventGone));
});

test("a record court-main can't store stops the run instead of passing for a failed road; roads are still deleted", async () => {
  const { deps, rec } = makeDeps({
    async save(name) {
      if (name === "03-diaries") throw new Error("disk full");
    },
  });
  await assert.rejects(runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 }), /03-diaries: Error: disk full/);
  assert.deepEqual(rec.destroyed.sort(), rec.prepared.sort());
  assert.equal(rec.prepared.length, 2);
});

test("an intake check that gives no answer is a failed check, not a refusal", async () => {
  const { deps } = makeDeps({ courtAsk: async () => ({ code: 1, stdout: "", stderr: "boom" }) });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.outcome, "intake-check-failed");
  const { deps: d2 } = makeDeps({ courtAsk: async () => ({ code: 0, stdout: JSON.stringify({ type: "result", is_error: false, structured_output: { decision: "accept" } }), stderr: "" }) });
  // An answer without the self-harm flag is not taken as an accept.
  assert.equal((await runTrial(d2, { caseInput: EXAMPLE_CASE, attempt: 9 })).outcome, "intake-check-failed");
});

test("the fallback reasons say so when the other task has no slot in the next 7 days", async () => {
  const { fakeModel } = await import("./pipeline-fakes.ts");
  const { at } = await import("./fixtures/example9.ts");
  // Every later day is full; the model gives no reasons, so the template is used.
  const days = ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"];
  const full = days.map((d, i) => ({ uid: `full${i}`, raw: "Busy", start: at(d, "06:00"), end: at(d, "23:00"), allDay: false, busy: true, status: "confirmed" as const }));
  const noReasons = async (job: any) => (job.system.includes("three-sentence") ? { code: 1, stdout: "", stderr: "x" } : fakeModel(job));
  const { deps, rec } = baseDeps([...entries, ...full], { courtAsk: noReasons });
  const r = await runTrial(deps, { caseInput: EXAMPLE_CASE, attempt: 9 });
  assert.equal(r.outcome, "verdict");
  const page = rec.pages.at(-1)!;
  assert.ok(!page.includes("next fits at none"));
  assert.ok(page.includes(S.noSlot7d));
});

test("a model output whose last line is not an object is a failed answer, not a crash", async () => {
  const { parseAnswer } = await import("../src/model/claude.ts");
  assert.equal(parseAnswer("null").ok, false);
  assert.equal(parseAnswer("{\"x\":1}\n42").ok, false);
});
