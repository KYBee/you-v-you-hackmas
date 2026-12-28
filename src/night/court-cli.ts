// Small commands court-main runs for the Mac-side orchestrator (option B).
//   node src/night/court-cli.ts calendar <trialDate>      -> prints calendar entries (JSON)
//   node src/night/court-cli.ts save <caseId> <name> <kind> < data.json   -> write-once into cases/
//   node src/night/court-cli.ts ask < job.json             -> runs one model job here (Claude token from file)

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
  console.log(JSON.stringify({ saved: `${caseId}/${name}.json`, savedAt: doc.savedAt }));
} else if (cmd === "ask") {
  const dir = mkdtempSync(join(tmpdir(), "job-"));
  writeFileSync(join(dir, "job.json"), await stdin());
  const token = readFileSync(join(homedir(), ".yvy-secrets", "claude_token"), "utf8");
  const p = spawn("node", [join(homedir(), "app", "scripts", "run-job.mjs"), join(dir, "job.json")], {
    stdio: ["pipe", "inherit", "inherit"],
  });
  p.stdin.end(token);
  p.on("close", (code) => process.exit(code ?? 1));
} else {
  console.error("usage: calendar <date> | save <case> <name> <kind> | ask");
  process.exit(2);
}
