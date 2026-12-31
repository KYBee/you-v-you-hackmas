// Cleanup touches only this run's roads, and model job files never outlive a run.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanupOwnRoads } from "../src/mac/cleanup.ts";
import { withJobFile } from "../src/model/jobfile.ts";
import { roadNamesFor } from "../src/night/pipeline.ts";

test("cleanup deletes only this run's two roads, and catches a late fork on the second pass", async () => {
  const own = roadNamesFor("2026-12-29", 3);
  const listed = [["road-a-2026-12-29-3", "road-a-2026-12-29-2", "road-other"], ["road-b-2026-12-29-3", "road-other"]];
  const destroyed: string[] = [];
  const waits: number[] = [];
  let pass = 0;
  await cleanupOwnRoads(own, {
    list: async () => listed[pass++] ?? [],
    destroy: async (n) => destroyed.push(n),
    sleep: async (ms) => void waits.push(ms),
  });
  assert.deepEqual(destroyed, ["road-a-2026-12-29-3", "road-b-2026-12-29-3"]);
  assert.deepEqual(waits, [60_000]);
});

test("the job folder is removed after an answer, a throw and a rejection", async () => {
  const base = mkdtempSync(join(tmpdir(), "yvy-job-"));
  let seen = "";
  const out = await withJobFile('{"note":"x"}', (p) => ((seen = p), readFileSync(p, "utf8")), "job-", base);
  assert.equal(out, '{"note":"x"}');
  assert.equal(existsSync(dirname(seen)), false);
  await assert.rejects(withJobFile("{}", () => { throw new Error("run failed"); }, "job-", base));
  await assert.rejects(withJobFile("{}", async () => Promise.reject(new Error("refused")), "job-", base));
  assert.deepEqual(readdirSync(base), []);
});
