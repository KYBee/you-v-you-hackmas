// Road handling from the Mac mini (option B): fork from road-base, check,
// narrow internet, run jobs with the token piped in, delete and confirm.

import { FlyApi, ORG, fly, pipeSecret } from "./fly.ts";

export const CHECKPOINT = "road-base";
export const ROAD_SPEND_USD = "0.5";
export const TOKEN_PATH = "/home/sprite/.yvy-secrets/claude_token";

export const api = new FlyApi();
export type Log = (step: string, detail?: unknown) => void;
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function exec(sprite: string, command: string, input?: string, timeoutMs = 120_000) {
  return fly(["sprites", "exec", "-o", ORG, "-s", sprite, "--", "sh", "-lc", command], input, timeoutMs);
}

export async function gate(name: string): Promise<string[]> {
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
  const svcs: [string, any][] = Array.isArray(raw) ? raw.map((s: any) => [String(s.name ?? "?"), s]) : Object.entries(raw?.data ?? {});
  for (const [k, s] of svcs) {
    if (s.process && (s.process.argv?.length || s.process.shell)) problems.push(`service ${k} runs a process`);
    if (s.exposure === "public") problems.push(`service ${k} is public`);
  }
  return problems;
}

/** Fork, check, limit spend, narrow internet, probe. Throws on any failure (caller deletes). */
export async function prepareRoad(name: string, log: Log, files: Record<string, string>): Promise<void> {
  const f = await fly(["sprites", "fork", "-o", ORG, "court-main", "--checkpoint", CHECKPOINT, "--name", name]);
  if (f.code !== 0) throw new Error(`fork ${name}: ${(f.stdout + f.stderr).slice(-200)}`);
  log("forked", name);
  const lim = await fly(["sprites", "spend-limit", "set", "-o", ORG, name, ROAD_SPEND_USD]);
  if (lim.code !== 0) throw new Error(`spend limit for ${name} not set: ${(lim.stdout + lim.stderr).slice(-160)}`);
  const problems = await gate(name);
  log("gate", { name, ok: problems.length === 0, problems });
  if (problems.length) throw new Error(`gate failed for ${name}`);
  await api.call("POST", `/v1/sprites/${name}/policy/network`, { rules: [{ domain: "api.anthropic.com", action: "allow" }] });
  // Model host reachable; everything else (internet, Sprites API, any connector) closed; no secrets.
  const closed = (p: string) =>
    /api\.anthropic\.com\S* (401|404|200)/.test(p) &&
    /example\.com (000|blocked)/.test(p) &&
    /api\.sprites\.dev\S* (000|blocked)/.test(p) &&
    /connectors\s+0\b/.test(p) &&
    /no-secrets/.test(p);
  // The network policy can take a moment to apply: retry until it holds, but never past a secret on disk.
  let probe = "";
  for (let i = 0; i < 6 && !closed(probe) && !/SECRETS-PRESENT/.test(probe); i++) {
    if (i) await sleep(5000);
    probe = (
      await exec(
        name,
        'for u in https://api.anthropic.com/v1/models https://example.com https://api.sprites.dev/v1/sprites; do printf "%s " $u; curl -s -o /dev/null -m 8 -w "%{http_code}\\n" $u || echo blocked; done; printf "connectors "; curl -s -m 8 http://sprite.internal/v1/gateway/list | python3 -c "import json,sys; print(len(json.load(sys.stdin).get(\\"connections\\", [])))" 2>/dev/null || echo unknown; test -e ~/.yvy-secrets && echo SECRETS-PRESENT || echo no-secrets',
      )
    ).stdout;
  }
  log("probe", { name, out: probe.trim().split("\n") });
  if (!closed(probe)) {
    throw new Error(`probe failed for ${name}`);
  }
  for (const [path, body] of Object.entries(files)) {
    const up = await exec(name, `cat > ${path} && chmod 700 ${path}`, body);
    if (up.code !== 0) throw new Error(`upload of ${path} to ${name} failed (exit ${up.code})`);
  }
}

/** Runs one model job file on a road, with the Claude token piped in for that run only. */
export async function roadJob(name: string, job: object, tag: string, timeoutMs = 300_000) {
  const path = `/tmp/job-${tag}.json`;
  const up = await exec(name, `cat > ${path}`, JSON.stringify(job));
  if (up.code !== 0) throw new Error(`upload of ${path} to ${name} failed (exit ${up.code})`);
  return pipeSecret(TOKEN_PATH, name, ["node", "/tmp/run-job.mjs", path], timeoutMs);
}

export async function destroyAndConfirm(name: string, log: Log): Promise<boolean> {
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
