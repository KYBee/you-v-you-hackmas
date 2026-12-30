// Intake screen: saves a case with the §3 fields, refuses bad input and
// edits after the night run started; a saved case runs through the pipeline.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { CalendarEntry } from "../src/calendar/ical.ts";
import { exhibits } from "./fixtures/example9.ts";

const DATA = mkdtempSync(join(tmpdir(), "yvy-intake-"));
process.env.YVY_DATA = DATA;
const { handle } = await import("../src/intake/server.ts");
const { runTrial, validateCase } = await import("../src/night/pipeline.ts");

const entries: CalendarEntry[] = exhibits()
  .filter((e) => e.kind === "calendar")
  .map((e: any) => ({ uid: e.id, raw: e.raw, start: e.start, end: e.end, allDay: e.allDay, busy: e.allDay ? false : e.busy, status: e.status }));

let screenAnswer: { decision: string; selfHarmSignal: boolean } | null = { decision: "accept", selfHarmSignal: false };
const server = createServer((req, res) => void handle(req, res, async () => entries, async () => screenAnswer));
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const exampleForm = () =>
  new URLSearchParams([
    ["trialDate", "2026-12-29"],
    ["A.name", "Gym"], ["A.minutes", "100"], ["A.deadlineKind", "none"], ["A.postponed", "2"], ["A.past", "2026-12-27|Gym"],
    ["B.name", "Blog draft"], ["B.minutes", "120"], ["B.deadlineKind", "event"], ["B.deadlineEvent", "2027-01-02|Blog post due"], ["B.postponed", "0"],
    ["note", ""],
  ]).toString();

test("the form lists calendar events for the deadline and the last 14 days", async () => {
  const html = await (await fetch(`${base}/?date=2026-12-29`)).text();
  assert.match(html, /Blog post due · 2027-01-02 all day/);
  assert.match(html, /name="A\.past" value="2026-12-27\|Gym"/);
});

test("filing the §9 case saves it and gives the early advice", async () => {
  const r = await fetch(`${base}/case`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: exampleForm() });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Saved for 2026-12-29/);
  assert.match(html, /already filed/);
  const saved = JSON.parse(readFileSync(join(DATA, "cases/2026-12-29/intake.json"), "utf8"));
  assert.deepEqual(saved.roads.B.deadline, { kind: "event", date: "2027-01-02", raw: "Blog post due" });
  assert.deepEqual(saved.roads.A.pastEvents, [{ date: "2026-12-27", raw: "Gym" }]);
  assert.deepEqual(validateCase(saved), []);
  assert.equal(saved.screened.decision, "accept");
});

test("a case the screening rejects is not saved; a danger signal gets the safety message", async () => {
  const { existsSync } = await import("node:fs");
  const body = exampleForm().replace("2026-12-29", "2026-12-31");
  screenAnswer = { decision: "reject", selfHarmSignal: false };
  let html = await (await fetch(`${base}/case`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body })).text();
  assert.match(html, /was not filed/);
  screenAnswer = { decision: "reject", selfHarmSignal: true };
  html = await (await fetch(`${base}/case`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body })).text();
  assert.match(html, /Are you safe\?/);
  assert.equal(existsSync(join(DATA, "cases/2026-12-31/intake.json")), false);
  screenAnswer = { decision: "accept", selfHarmSignal: false };
});

test("records of an earlier manual run for the same date do not lock the intake", async () => {
  mkdirSync(join(DATA, "cases/2027-01-04/attempt-3"), { recursive: true });
  writeFileSync(join(DATA, "cases/2027-01-04/01-case.json"), "{}");
  const r = await fetch(`${base}/case`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: exampleForm().replace("2026-12-29", "2027-01-04") });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Saved for 2027-01-04/);
});

test("bad input is not saved", async () => {
  const body = exampleForm().replace("A.minutes=100", "A.minutes=500");
  const r = await fetch(`${base}/case`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
  assert.equal(r.status, 400);
  assert.match(await r.text(), /Not saved: A: minutes 15-180/);
});

test("after the night run starts the case can't be edited", async () => {
  mkdirSync(join(DATA, "cases/2026-12-30"), { recursive: true });
  writeFileSync(join(DATA, "cases/2026-12-30/intake-locked.json"), "{}");
  const html = await (await fetch(`${base}/?date=2026-12-30`)).text();
  assert.match(html, /can no longer be edited/);
  const r = await fetch(`${base}/case`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: exampleForm().replace("2026-12-29", "2026-12-30") });
  assert.equal(r.status, 409);
});

test("the saved case runs through the pipeline (fake answers) to the same verdict as §9", async () => {
  const saved = JSON.parse(readFileSync(join(DATA, "cases/2026-12-29/intake.json"), "utf8"));
  const { makeDeps } = await import("./pipeline-fakes.ts");
  const { deps } = makeDeps(entries);
  const r = await runTrial(deps, { caseInput: saved, attempt: 9 });
  assert.deepEqual(r.before, [24, 20]);
  assert.deepEqual(r.after, [29, 50]);
  assert.equal(r.winner, "Blog draft");
  assert.equal(r.calls, 11); // screening already done at intake: 1 + 11 = 12
  server.close();
});
