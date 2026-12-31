// Brief §12-1 tests 21 and 22.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CaseStore, LOCK_TTL_MS } from "../src/store/caseStore.ts";

const CASE = "2026-12-29";
const fresh = () => new CaseStore(mkdtempSync(join(tmpdir(), "yvy-store-")));
const files = (s: CaseStore) => readdirSync(s.dir(CASE)).filter((f) => f.endsWith(".json")).sort();

test("22a: the same stage twice leaves one record", async () => {
  const s = fresh();
  const first = s.writeOnce(CASE, "02-exhibits", "exhibit", { n: 1 });
  const second = s.writeOnce(CASE, "02-exhibits", "exhibit", { n: 2 });
  assert.deepEqual(second.data, first.data);
  assert.deepEqual(files(s), ["02-exhibits.json"]);
});

test("22d: a second run is refused the lock; a lock older than 60 minutes expires", () => {
  const s = fresh();
  assert.ok(s.lock(CASE));
  assert.equal(s.lock(CASE), null);
  const old = (Date.now() - LOCK_TTL_MS - 60_000) / 1000;
  utimesSync(join(s.dir(CASE), "run.lock"), old, old);
  assert.ok(s.lock(CASE));
});

test("a record name that could leave the case folder is refused", () => {
  assert.throws(() => fresh().writeOnce(CASE, "../../x", "exhibit", {}), /bad record name/);
});
