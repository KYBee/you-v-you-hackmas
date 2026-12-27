// Brief §12-1 tests 21 and 22.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CaseStore, LOCK_TTL_MS, runStages, type Stage } from "../src/store/caseStore.ts";
import { calendarGate } from "../src/court/gate.ts";

const CASE = "2026-12-29";
const fresh = () => new CaseStore(mkdtempSync(join(tmpdir(), "yvy-store-")));
const files = (s: CaseStore) => readdirSync(s.dir(CASE)).filter((f) => f.endsWith(".json")).sort();

test("21: a failed read adjourns; an empty calendar goes ahead", () => {
  assert.deepEqual(calendarGate({ ok: false, error: "timeout" }), { proceed: false, notice: "calendar-unreadable" });
  assert.deepEqual(calendarGate({ ok: true, entries: [] }), { proceed: true, notice: "empty-calendar" });
});

function counted(names: string[]) {
  const calls = new Map<string, number>();
  const stages: Stage[] = names.map((name) => ({
    name,
    kind: "test",
    run: async () => {
      calls.set(name, (calls.get(name) ?? 0) + 1);
      await new Promise((r) => setTimeout(r, 5));
      return { name };
    },
  }));
  return { calls, stages };
}

test("22a: the same stage twice leaves one record", async () => {
  const s = fresh();
  const first = s.writeOnce(CASE, "02-exhibits", "exhibit", { n: 1 });
  const second = s.writeOnce(CASE, "02-exhibits", "exhibit", { n: 2 });
  assert.deepEqual(second.data, first.data);
  assert.deepEqual(files(s), ["02-exhibits.json"]);
});

test("22b: stopping right after a save and starting again resumes", async () => {
  const s = fresh();
  s.writeOnce(CASE, "01-case", "case", { name: "01-case" }); // saved before a crash
  const { calls, stages } = counted(["01-case", "02-exhibits", "03-fork"]);
  assert.equal(await runStages(s, CASE, stages), "done");
  assert.equal(calls.get("01-case"), undefined);
  assert.equal(calls.get("02-exhibits"), 1);
  assert.deepEqual(files(s), ["01-case.json", "02-exhibits.json", "03-fork.json"]);
});

test("22c: two runs at once: one does the work, the other does nothing", async () => {
  const s = fresh();
  const { calls, stages } = counted(["01-case", "02-exhibits"]);
  const results = await Promise.all([runStages(s, CASE, stages), runStages(s, CASE, stages)]);
  assert.deepEqual(results.sort(), ["done", "locked"]);
  assert.equal(calls.get("01-case"), 1);
  assert.equal(calls.get("02-exhibits"), 1);
  assert.deepEqual(files(s), ["01-case.json", "02-exhibits.json"]);
});

test("22d: a lock older than 60 minutes expires", () => {
  const s = fresh();
  assert.ok(s.lock(CASE));
  assert.equal(s.lock(CASE), null);
  const old = (Date.now() - LOCK_TTL_MS - 60_000) / 1000;
  utimesSync(join(s.dir(CASE), "run.lock"), old, old);
  assert.ok(s.lock(CASE));
});
