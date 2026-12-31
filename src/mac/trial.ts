// One full trial on Sprites, run from the Mac mini (option B: the Mac mini forks and deletes).
// usage: node src/mac/trial.ts <case.json | example | court:YYYY-MM-DD> <attempt>
//   court:DATE reads the case the owner filed on the intake screen (court-main ~/data/cases/DATE/intake.json)
// Hard cap 45 minutes; roads are always deleted; at most 18 model calls.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EXAMPLE_CASE, roadNamesFor, runTrial, validateCase, type CaseInput, type Deps } from "../night/pipeline.ts";
import { cleanupOwnRoads } from "./cleanup.ts";
import { api, destroyAndConfirm, exec, prepareRoad, roadJob, sleep } from "./roads.ts";

const arg = process.argv[2] ?? "example";
const ATTEMPT = Number(process.argv[3] ?? 1);
if (!Number.isInteger(ATTEMPT) || ATTEMPT < 1) {
  console.error("attempt must be a whole number from 1");
  process.exit(2);
}
async function loadCase(): Promise<CaseInput> {
  if (arg === "example") return EXAMPLE_CASE;
  if (arg.startsWith("court:")) {
    const d = arg.slice(6);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("court:YYYY-MM-DD");
    const r = await exec("court-main", `cat ~/data/cases/${d}/intake.json`);
    if (r.code !== 0) throw new Error(`no filed case for ${d}`);
    return JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
  }
  return JSON.parse(readFileSync(arg, "utf8"));
}
const caseInput: CaseInput = await loadCase();
const errs = validateCase(caseInput);
if (errs.length) {
  console.error("case is not valid:", errs.join("; "));
  process.exit(2);
}
const TRIAL = caseInput.trialDate;
const CASE = ATTEMPT > 1 ? `${TRIAL}/attempt-${ATTEMPT}` : TRIAL;
const LIMIT_MS = 45 * 60_000;
const root = fileURLToPath(new URL("../../", import.meta.url));
const RUNNER = readFileSync(`${root}scripts/run-job.mjs`, "utf8");
const localDir = `${root}.local/cases/${CASE}`;
mkdirSync(localDir, { recursive: true });

const events: { at: string; step: string; detail?: unknown }[] = [];
const log = (step: string, detail?: unknown) => {
  events.push({ at: new Date().toISOString(), step, detail });
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${step} ${detail === undefined ? "" : JSON.stringify(detail)}`);
};

const deps: Deps = {
  async readCalendar() {
    const r = await exec("court-main", `cd ~/app && node src/night/court-cli.ts calendar ${TRIAL}`);
    const j = JSON.parse(r.stdout.slice(Math.max(0, r.stdout.indexOf("{"))) || "{}");
    if (!j.ok) throw new Error(`calendar: ${j.error ?? r.stderr.slice(-160)}`);
    return j.entries;
  },
  courtAsk: (job) => exec("court-main", "cd ~/app && node src/night/court-cli.ts ask", JSON.stringify(job), 600_000),
  prepareRoad: (name) => prepareRoad(name, log, { "/tmp/run-job.mjs": RUNNER }),
  roadJob: (name, job, tag) => roadJob(name, job, tag),
  destroyRoad: async (name) => ((await api.get(name)) ? destroyAndConfirm(name, log) : true),
  async save(name, kind, data) {
    writeFileSync(`${localDir}/${name}.json`, JSON.stringify(data, null, 2));
    const r = await exec("court-main", `cd ~/app && node src/night/court-cli.ts save ${CASE} ${name} ${kind}`, JSON.stringify(data));
    if (r.code !== 0) throw new Error(`save ${name} failed: ${r.stderr.slice(-200)}`);
    // §4-2: the record on court-main must match what we hold before roads are deleted.
    const want = createHash("sha256").update(JSON.stringify(JSON.parse(JSON.stringify(data)))).digest("hex");
    const got = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))).sha256;
    if (got !== want) throw new Error(`save ${name}: court-main holds a different record (fingerprint mismatch)`);
  },
  async writePage(html) {
    writeFileSync(`${localDir}/verdict.html`, html);
    const r = await exec("court-main", `mkdir -p ~/data/cases/${CASE} && cat > ~/data/cases/${CASE}/verdict.html`, html);
    if (r.code !== 0) throw new Error(`verdict page not stored on court-main: ${r.stderr.slice(-160)}`);
  },
  sleep,
  log,
};

// ---- preflight: money (§14) and one run per case (§4-2) ----
const STOP_CENTS = 70; // stop before the $0.80 line with room for one more run
const cm = await api.get("court-main");
const spent = cm?.spend_limit?.month_spend_cents ?? null;
log("spend", { courtMainCents: spent, estimatedAt: cm?.spend_limit?.spend_estimated_at });
if (spent === null || spent >= STOP_CENTS) {
  log("stop", spent === null ? "court-main spend estimate unavailable" : `court-main spend ${spent}¢ is at the stop line`);
  process.exit(4);
}
// Each attempt number is used once: records are write-once, so a second run would stop at a fingerprint mismatch.
// A run that stopped early (calendar unreadable) leaves only 10-verdict, so check both ends.
const used = await exec("court-main", `test -e ~/data/cases/${CASE}/01-case.json -o -e ~/data/cases/${CASE}/10-verdict.json`);
if (used.code === 0) {
  log("stop", `attempt ${ATTEMPT} of ${TRIAL} was already run; use attempt ${ATTEMPT + 1}`);
  process.exit(3);
}
// Never touch a Sprite this run did not make: stop if a road name is already taken.
for (const n of roadNamesFor(TRIAL, ATTEMPT)) {
  if (await api.get(n)) {
    log("stop", `a Sprite named ${n} already exists; delete it or use another attempt number`);
    process.exit(3);
  }
}
const lock = await exec("court-main", `cd ~/app && node src/night/court-cli.ts lock ${CASE}`);
if (lock.code !== 0) {
  log("stop", `case ${CASE} is locked by another run`);
  process.exit(3);
}

if (arg.startsWith("court:")) {
  const il = await exec("court-main", `cd ~/app && node src/night/court-cli.ts intake-lock ${TRIAL}`);
  if (il.code !== 0) {
    log("stop", "the intake screen could not be locked for this case");
    await exec("court-main", `cd ~/app && node src/night/court-cli.ts unlock ${CASE}`);
    process.exit(3);
  }
  // An edit saved between the first read and the lock would be lost: stop and let the next run pick it up.
  const now = await loadCase().catch(() => null);
  if (JSON.stringify(now) !== JSON.stringify(caseInput)) {
    log("stop", "the filed case changed while the run was starting; start it again");
    await exec("court-main", `rm -f ~/data/cases/${TRIAL}/intake-locked.json`);
    await exec("court-main", `cd ~/app && node src/night/court-cli.ts unlock ${CASE}`);
    process.exit(3);
  }
}

async function cleanup() {
  // Only this run's two roads. Twice, a minute apart: a fork that was still in flight at the time limit is caught by the second pass.
  await cleanupOwnRoads(roadNamesFor(TRIAL, ATTEMPT), { list: () => api.listNames("road-"), destroy: (n) => destroyAndConfirm(n, log), sleep });
}

let exitCode = 0;
const deadline = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("45-minute limit")), LIMIT_MS));
Promise.race([runTrial(deps, { caseInput, attempt: ATTEMPT }), deadline])
  .then(async (r) => {
    log("done", { ...r, roadsLeft: await api.listNames("road-").catch((e) => [`list failed: ${String(e).slice(0, 80)}`]) });
    // No verdict was given: open the intake screen again so the case can be edited or refiled.
    if ((r.outcome !== "verdict" || r.method === "adjourned") && arg.startsWith("court:")) await exec("court-main", `rm -f ~/data/cases/${TRIAL}/intake-locked.json`);
    if (r.outcome === "intake-check-failed") exitCode = 1;
    if (Object.values(r.roadsDeleted).some((x) => !x)) exitCode = 5;
  })
  .catch(async (e) => {
    exitCode = 1;
    log("error", String(e).slice(0, 400));
    await cleanup();
    // No verdict here either: let the filed case be edited again.
    if (arg.startsWith("court:")) await exec("court-main", `rm -f ~/data/cases/${TRIAL}/intake-locked.json`);
  })
  .finally(async () => {
    await exec("court-main", `cd ~/app && node src/night/court-cli.ts unlock ${CASE}`);
    writeFileSync(`${localDir}/run-log.json`, JSON.stringify(events, null, 2));
    process.exit(exitCode);
  });
