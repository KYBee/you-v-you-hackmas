// Small commands court-main runs for the Mac-side orchestrator (option B).
//   node src/night/court-cli.ts calendar <trialDate>      -> prints calendar entries (JSON)
//   node src/night/court-cli.ts save <caseId> <name> <kind> < data.json   -> write-once into cases/
//   node src/night/court-cli.ts ask < job.json             -> runs one model job here (Claude token from file)
//   node src/night/court-cli.ts lock <caseId> | unlock <caseId>   -> one run per case (expires after 60 min)

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fetchIcs } from "../calendar/gateway.ts";
import { readIcs } from "../calendar/ical.ts";
import { window } from "../court/exhibits.ts";
import { withJobFile } from "../model/jobfile.ts";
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
    try {
      console.log(JSON.stringify({ ok: true, entries: readIcs(got.text, from, to) }));
    } catch (e) {
      console.log(JSON.stringify({ ok: false, error: String(e).slice(0, 160) }));
    }
  }
} else if (cmd === "save") {
  const [caseId, name, kind] = args;
  // Names come from the Mac-side runner; keep them to plain record names inside cases/.
  if (!/^\d{4}-\d{2}-\d{2}(\/attempt-\d+)?$/.test(caseId ?? "") || !/^[0-9]{2}-[a-z]+$/.test(name ?? "") || !/^[a-z]+$/.test(kind ?? "")) {
    console.error("save: bad case, record or kind name");
    process.exit(2);
  }
  const store = new CaseStore(join(homedir(), "data"));
  const doc = store.writeOnce(caseId, name, kind, JSON.parse(await stdin()));
  // Fingerprint of what is actually stored, so the caller can compare before deleting roads.
  const sha256 = createHash("sha256").update(JSON.stringify(doc.data)).digest("hex");
  console.log(JSON.stringify({ saved: `${caseId}/${name}.json`, savedAt: doc.savedAt, sha256 }));
} else if (cmd === "ask") {
  const job = await stdin();
  const token = readFileSync(join(homedir(), ".yvy-secrets", "claude_token"), "utf8");
  // The job folder is removed before exiting, whatever the run's outcome.
  const code = await withJobFile(job, (path) =>
    new Promise<number>((resolve) => {
      const p = spawn("node", [join(homedir(), "app", "scripts", "run-job.mjs"), path], {
        stdio: ["pipe", "inherit", "inherit"],
      });
      p.on("error", () => resolve(1));
      p.on("close", (c) => resolve(c ?? 1));
      p.stdin.end(token);
    }),
  );
  process.exit(code);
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
