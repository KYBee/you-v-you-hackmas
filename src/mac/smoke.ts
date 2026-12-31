// Option B one-line check (brief §13), run from the Mac mini:
// read calendar on court-main → fork two roads from road-base → check them →
// narrow internet → one model call each → save records on court-main →
// delete both and confirm. Whole run is capped at 45 minutes; roads are
// always deleted at the end, success or failure.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FlyApi, ORG, fly, pipeSecret } from "./fly.ts";
import { parseAnswer } from "../model/claude.ts";

const LIMIT_MS = 45 * 60_000;
const CHECKPOINT = "road-base";
const ROAD_SPEND_USD = "0.5";
const TOKEN_PATH = "/home/sprite/.yvy-secrets/claude_token";
const RUNNER = readFileSync(fileURLToPath(new URL("../../scripts/road-run-model.sh", import.meta.url)), "utf8");

const started = Date.now();
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const api = new FlyApi();
const events: { at: string; step: string; detail?: unknown }[] = [];
const log = (step: string, detail?: unknown) => {
  events.push({ at: new Date().toISOString(), step, detail });
  console.log(JSON.stringify({ step, detail }));
};
const left = () => LIMIT_MS - (Date.now() - started);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function exec(sprite: string, command: string, input?: string, timeoutMs = 120_000) {
  return fly(["sprites", "exec", "-o", ORG, "-s", sprite, "--", "sh", "-lc", command], input, timeoutMs);
}

async function gate(name: string): Promise<string[]> {
  const problems: string[] = [];
  const info = await api.get(name);
  if (!info) return ["not found after fork"];
  if (info.url_settings?.auth !== "sprite") problems.push(`url auth ${info.url_settings?.auth}`);
  const labels = Array.isArray(info.labels) ? info.labels : Object.keys(info.labels ?? {});
  if (labels.length) problems.push(`labels ${labels.join(",")}`);
  const autos = (await api.json<{ data: unknown[] }>("GET", `/v1/sprites/${name}/automations`)).data;
  if (autos.length) problems.push(`${autos.length} automation(s)`);
  // The API answers either a list of services or {data: {name: service}}.
  const raw = await api.json<any>("GET", `/v1/sprites/${name}/services`);
  const svcs: [string, any][] = Array.isArray(raw)
    ? raw.map((s: any) => [String(s.name ?? "?"), s])
    : Object.entries(raw?.data ?? {});
  for (const [k, s] of svcs) {
    if (s.process && (s.process.argv?.length || s.process.shell)) problems.push(`service ${k} runs a process`);
    if (s.exposure === "public") problems.push(`service ${k} is public`);
  }
  return problems;
}

async function destroyAndConfirm(name: string): Promise<boolean> {
  await fly(["sprites", "destroy", "-o", ORG, name, "--yes"]);
  for (let i = 0; i < 10; i++) {
    const listed = (await api.listNames("road-")).includes(name);
    if (!listed && !(await api.get(name))) {
      log("deleted", { name, checks: i + 1 });
      return true;
    }
    await sleep(i < 3 ? 3000 : 12_000);
  }
  log("delete-unconfirmed", { name });
  return false;
}

async function run(names: string[]) {
  const cal = await exec("court-main", "cd ~/app && node src/night/calcheck.ts");
  log("calendar", cal.stdout.trim().split("\n"));
  if (!/^OK /m.test(cal.stdout)) throw new Error("calendar check failed");

  for (const name of names) {
    const f = await fly(["sprites", "fork", "-o", ORG, "court-main", "--checkpoint", CHECKPOINT, "--name", name]);
    if (f.code !== 0) throw new Error(`fork ${name}: ${(f.stdout + f.stderr).slice(-200)}`);
    log("forked", name);
    await fly(["sprites", "spend-limit", "set", "-o", ORG, name, ROAD_SPEND_USD]);
    const problems = await gate(name);
    log("gate", { name, ok: problems.length === 0, problems });
    if (problems.length) throw new Error(`gate failed for ${name}`);
    await api.call("POST", `/v1/sprites/${name}/policy/network`, { rules: [{ domain: "api.anthropic.com", action: "allow" }] });
    let probe = "";
    for (let i = 0; i < 6 && !/no-secrets/.test(probe); i++) {
      if (i) await sleep(5000);
      probe = (
        await exec(
          name,
          'for u in https://api.anthropic.com/v1/models https://example.com; do printf "%s " $u; curl -s -o /dev/null -m 8 -w "%{http_code}\\n" $u || echo blocked; done; test -e ~/.yvy-secrets && echo SECRETS-PRESENT || echo no-secrets',
        )
      ).stdout;
    }
    log("probe", { name, out: probe.trim().split("\n") });
    if (!/api\.anthropic\.com\S* (401|404|200)/.test(probe) || !/example\.com (000|blocked)/.test(probe) || /SECRETS-PRESENT/.test(probe)) {
      throw new Error(`probe failed for ${name}`);
    }
    await exec(name, "cat > /tmp/run-model.sh && chmod 700 /tmp/run-model.sh", RUNNER);
  }

  const results = await Promise.all(
    names.map(async (name) => {
      const side = name.startsWith("road-a") ? "A" : "B";
      const r = await pipeSecret(TOKEN_PATH, name, ["env", `ROAD=${side}`, "sh", "/tmp/run-model.sh", "json"], Math.min(600_000, left()));
      const ans = parseAnswer<{ road: string; moment: string }>(r.stdout);
      return { side, name, exit: r.code, ans };
    }),
  );

  for (const res of results) {
    const body = JSON.stringify({ name: res.name, exit: res.exit, answer: res.ans });
    const sha = createHash("sha256").update(body).digest("hex");
    const dir = `~/data/smoke/${stamp}`;
    await exec("court-main", `mkdir -p ${dir} && cat > ${dir}/${res.side}.json`, body);
    const back = (await exec("court-main", `sha256sum ${dir}/${res.side}.json | cut -d' ' -f1`)).stdout.trim();
    log("model", { name: res.name, ok: res.ans.ok, error: res.ans.error, moment: res.ans.data?.moment, saved: back === sha });
  }
}

async function main() {
  const names = [`road-a-smoke-${stamp.slice(11, 19)}`, `road-b-smoke-${stamp.slice(11, 19)}`];
  // Only this run's own names; other Sprites starting with "road-" are left alone.
  for (const old of (await api.listNames("road-")).filter((n) => names.includes(n))) {
    log("cleanup-old", old);
    await destroyAndConfirm(old);
  }
  const deadline = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("45-minute limit")), LIMIT_MS));
  let code = 0;
  try {
    await Promise.race([run(names), deadline]);
  } catch (e) {
    code = 1;
    log("error", String(e).slice(0, 300));
  } finally {
    for (const n of names) if (await api.get(n)) await destroyAndConfirm(n);
    const remaining = await api.listNames("road-");
    log("finish", { roadsLeft: remaining, minutes: Math.round((Date.now() - started) / 60000) });
    const record = JSON.stringify(events, null, 2);
    await exec("court-main", `mkdir -p ~/data/smoke/${stamp} && cat > ~/data/smoke/${stamp}/log.json`, record);
    process.exit(code || (remaining.some((n) => names.includes(n)) ? 5 : 0));
  }
}

main();
