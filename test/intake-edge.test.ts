// Intake screen edge cases: titles with "|", two events with one title, an unchosen deadline,
// a bad date in the address, a cross-site post, and case files with the wrong shape.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { CalendarEntry } from "../src/calendar/ical.ts";
import { at } from "./fixtures/example9.ts";

const DATA = mkdtempSync(join(tmpdir(), "yvy-intake-edge-"));
process.env.YVY_DATA = DATA;
const { handle } = await import("../src/intake/server.ts");
const { validateCase, EXAMPLE_CASE } = await import("../src/night/pipeline.ts");

const ev = (uid: string, raw: string, d: string, from: string, to: string): CalendarEntry => ({ uid, raw, start: at(d, from), end: at(d, to), allDay: false, busy: true, status: "confirmed" });
const entries = [
  ev("u1", "Design | Review", "2026-12-31", "10:00", "11:00"),
  ev("u2", "Review", "2026-12-31", "09:00", "09:30"),
  ev("u3", "Review", "2026-12-31", "18:00", "18:30"),
];
const server = createServer((req, res) => void handle(req, res, async () => entries, async () => ({ decision: "accept", selfHarmSignal: false })));
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
test.after(() => server.close());

const form = (deadlineEvent: string, date = "2026-12-30") =>
  new URLSearchParams([
    ["trialDate", date],
    ["A.name", "Gym"], ["A.minutes", "60"], ["A.deadlineKind", "none"], ["A.postponed", "0"],
    ["B.name", "Slides"], ["B.minutes", "60"], ["B.deadlineKind", "event"], ["B.deadlineEvent", deadlineEvent], ["B.postponed", "0"],
    ["note", ""],
  ]).toString();
const post = (body: string, headers: Record<string, string> = {}) =>
  fetch(`${base}/case`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body });

test("a deadline event whose title contains | is kept whole", async () => {
  const r = await post(form("2026-12-31|Design | Review"));
  assert.equal(r.status, 200);
  const saved = JSON.parse(readFileSync(join(DATA, "cases/2026-12-30/intake.json"), "utf8"));
  assert.deepEqual(saved.roads.B.deadline, { kind: "event", date: "2026-12-31", raw: "Design | Review" });
});

test("two events with the same title on the same day are refused instead of guessed", async () => {
  const r = await post(form("2026-12-31|Review", "2026-12-29"));
  assert.equal(r.status, 400);
  assert.match(await r.text(), /two events named &quot;Review&quot; on 2026-12-31/);
});

test("choosing 'a calendar event' without picking one is refused, not saved as no deadline", async () => {
  const r = await post(form("", "2026-12-28"));
  assert.equal(r.status, 400);
  assert.match(await r.text(), /pick the deadline event/);
});

test("a bad date in the address falls back to tomorrow; a cross-site post is refused", async () => {
  const g = await fetch(`${base}/?date=../../etc`);
  assert.equal(g.status, 200);
  assert.doesNotMatch(await g.text(), /RangeError|etc/);
  const x = await post(form("2026-12-31|Design | Review", "2026-12-27"), { "sec-fetch-site": "cross-site" });
  assert.equal(x.status, 403);
});

test("case files with the wrong shape get errors, not a crash", () => {
  assert.deepEqual(validateCase(EXAMPLE_CASE), []);
  assert.ok(validateCase({ ...EXAMPLE_CASE, trialDate: "2026-13-45" }).includes("trial date"));
  assert.deepEqual(validateCase({ trialDate: "2026-12-29", note: "" } as any), ["A: missing", "B: missing"]);
  const noDate = { ...EXAMPLE_CASE, roads: { ...EXAMPLE_CASE.roads, B: { ...EXAMPLE_CASE.roads.B, deadline: { kind: "date", date: "" } } } } as any;
  assert.ok(validateCase(noDate).includes("B: deadline date"));
  const same = { ...EXAMPLE_CASE, roads: { ...EXAMPLE_CASE.roads, B: { ...EXAMPLE_CASE.roads.B, name: "gym " } } };
  assert.ok(validateCase(same).includes("the two tasks need different names"));
});
