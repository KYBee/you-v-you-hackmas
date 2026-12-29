// One full trial on Sprites, run from the Mac mini (option B: the Mac mini forks and deletes).
// usage: node src/mac/trial.ts <case.json | example> <attempt>
// Hard cap 45 minutes; roads are always deleted; at most 18 model calls.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EXAMPLE_CASE, runTrial, validateCase, type CaseInput, type Deps } from "../night/pipeline.ts";
import { api, destroyAndConfirm, exec, prepareRoad, roadJob, sleep } from "./roads.ts";

const arg = process.argv[2] ?? "example";
const ATTEMPT = Number(process.argv[3] ?? 1);
const caseInput: CaseInput = arg === "example" ? EXAMPLE_CASE : JSON.parse(readFileSync(arg, "utf8"));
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
  },
  async writePage(html) {
    writeFileSync(`${localDir}/verdict.html`, html);
    await exec("court-main", `mkdir -p ~/data/cases/${CASE} && cat > ~/data/cases/${CASE}/verdict.html`, html);
  },
  sleep,
  log,
};

const deadline = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("45-minute limit")), LIMIT_MS));
Promise.race([runTrial(deps, { caseInput, attempt: ATTEMPT }), deadline])
  .then(async (r) => log("done", { ...r, roadsLeft: await api.listNames("road-") }))
  .catch(async (e) => {
    log("error", String(e).slice(0, 400));
    for (const n of await api.listNames("road-")) await destroyAndConfirm(n, log);
  })
  .finally(() => {
    writeFileSync(`${localDir}/run-log.json`, JSON.stringify(events, null, 2));
    process.exit(0);
  });
