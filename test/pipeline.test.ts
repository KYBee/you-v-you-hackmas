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
