// Small commands court-main runs for the Mac-side orchestrator (option B).
//   node src/night/court-cli.ts calendar <trialDate>      -> prints calendar entries (JSON)
//   node src/night/court-cli.ts save <caseId> <name> <kind> < data.json   -> write-once into cases/
//   node src/night/court-cli.ts ask < job.json             -> runs one model job here (Claude token from file)
//   node src/night/court-cli.ts lock <caseId> | unlock <caseId>   -> one run per case (expires after 60 min)

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fetchIcs } from "../calendar/gateway.ts";
import { readIcs } from "../calendar/ical.ts";
import { window } from "../court/exhibits.ts";
import { CaseStore } from "../store/caseStore.ts";

async function stdin(): Promise<string> {
  let s = "";
  for await (const c of process.stdin) s += c;
  return s;
}

const [cmd, ...args] = process.argv.slice(2);

if (cmd === "calendar") {
  const got = await fetchIcs();
  if (!got.ok) {
    console.log(JSON.stringify({ ok: false, error: got.error }));
  } else {
    const { from, to } = window(args[0]);
    console.log(JSON.stringify({ ok: true, entries: readIcs(got.text, from, to) }));
  }
} else if (cmd === "save") {
  const [caseId, name, kind] = args;
  const store = new CaseStore(join(homedir(), "data"));
  const doc = store.writeOnce(caseId, name, kind, JSON.parse(await stdin()));
  // Fingerprint of what is actually stored, so the caller can compare before deleting roads.
  const sha256 = createHash("sha256").update(JSON.stringify(doc.data)).digest("hex");
  console.log(JSON.stringify({ saved: `${caseId}/${name}.json`, savedAt: doc.savedAt, sha256 }));
} else if (cmd === "ask") {
  const dir = mkdtempSync(join(tmpdir(), "job-"));
  writeFileSync(join(dir, "job.json"), await stdin());
  const token = readFileSync(join(homedir(), ".yvy-secrets", "claude_token"), "utf8");
  const p = spawn("node", [join(homedir(), "app", "scripts", "run-job.mjs"), join(dir, "job.json")], {
    stdio: ["pipe", "inherit", "inherit"],
  });
  p.stdin.end(token);
  p.on("close", (code) => process.exit(code ?? 1));
} else if (cmd === "lock") {
  const store = new CaseStore(join(homedir(), "data"));
  const release = store.lock(args[0]);
  console.log(JSON.stringify({ locked: !!release }));
  process.exit(release ? 0 : 3);
} else if (cmd === "intake-lock") {
  // A run started from the filed case: the intake screen stops accepting edits for that date.
  const d = args[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) process.exit(2);
  const dir = join(homedir(), "data", "cases", d);
  writeFileSync(join(dir, "intake-locked.json"), JSON.stringify({ at: new Date().toISOString() }));
  console.log(JSON.stringify({ intakeLocked: d }));
} else if (cmd === "unlock") {
  const store = new CaseStore(join(homedir(), "data"));
  rmSync(join(store.dir(args[0]), "run.lock"), { force: true });
  console.log(JSON.stringify({ unlocked: true }));
} else {
  console.error("usage: calendar <date> | save <case> <name> <kind> | ask");
  process.exit(2);
}
