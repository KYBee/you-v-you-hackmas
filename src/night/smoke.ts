// The one-line check from brief §13, run on court-main by an automation:
// wake → read calendar → fork two roads from road-base → check rights and
// internet → one model call on each → collect records → delete and confirm.
// The content is fake on purpose.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { readIcs } from "../calendar/ical.ts";
import { Sprites } from "../sprites/api.ts";
import { claudeArgv, claudeEnv, parseAnswer } from "../model/claude.ts";
import { CHECKPOINT, SOURCE, checkRoad, destroyAndConfirm, execWhenReady, narrowInternet } from "./roads.ts";

const HOME = homedir();
const SECRETS = join(HOME, ".yvy-secrets");
const DATA = join(HOME, "data");
const FORK_LIMIT_STOP = 80;

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const runDir = join(DATA, "smoke", stamp);
mkdirSync(runDir, { recursive: true });
const events: { at: string; step: string; detail?: unknown }[] = [];
const log = (step: string, detail?: unknown) => {
  events.push({ at: new Date().toISOString(), step, detail });
  console.log(JSON.stringify({ step, detail }));
  writeFileSync(join(runDir, "log.json"), JSON.stringify(events, null, 2));
};

function secret(name: string): string | null {
  const p = join(SECRETS, name);
  return existsSync(p) ? readFileSync(p, "utf8").trim() : null;
}

function bumpForkCount(n: number): number {
  const p = join(DATA, "fork-count.json");
  const cur = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")).count : 0;
  writeFileSync(p, JSON.stringify({ count: cur + n, updatedAt: new Date().toISOString() }));
  return cur + n;
}

async function readCalendar(): Promise<{ ok: boolean; count?: number; error?: string }> {
  try {
    const list: any = await (await fetch("http://sprite.internal/v1/gateway/list")).json();
    const conns: any[] = list.connections ?? [];
    const cal = conns.find((c) => /calendar/i.test(`${c.name ?? ""} ${c.description ?? ""}`) && c.gateway_base_url);
    if (!cal) return { ok: false, error: `no calendar connector (connections: ${conns.length})` };
    const res = await fetch(`${cal.gateway_base_url.replace(/\/$/, "")}/basic.ics`);
    if (!res.ok) return { ok: false, error: `gateway answered ${res.status}` };
    const now = Date.now();
    const entries = readIcs(await res.text(), now - 14 * 86_400_000, now + 9 * 86_400_000);
    return { ok: true, count: entries.length };
  } catch (e) {
    return { ok: false, error: String(e).slice(0, 200) };
  }
}

async function main() {
  log("start", { host: process.env.SPRITE_NAME, node: process.version });

  const cal = await readCalendar();
  log("calendar", cal);

  const sToken = secret("sprites_token");
  const cToken = secret("claude_token");
  if (!sToken) return log("stop", "no sprites token on court-main");
  if (!cToken) return log("stop", "no claude token on court-main");
  const api = new Sprites(sToken);

  // Clear any road left from an earlier run.
  for (const old of await api.list("road-")) {
    log("cleanup-old", old.name);
    await destroyAndConfirm(api, old.name, log);
  }

  const used = bumpForkCount(0);
  if (used + 2 > FORK_LIMIT_STOP) return log("stop", `fork count ${used} near the token limit`);

  const names = [`road-a-smoke-${stamp.slice(11, 19)}`, `road-b-smoke-${stamp.slice(11, 19)}`];
  const records: Record<string, unknown> = {};
  try {
    for (const name of names) {
      bumpForkCount(1);
      await api.fork(SOURCE, CHECKPOINT, name);
      log("forked", name);
      const gate = await checkRoad(api, name);
      log("gate", { name, ...gate });
      if (!gate.ok) throw new Error(`gate failed for ${name}: ${gate.problems.join("; ")}`);
      await narrowInternet(api, name);
      log("policy", { name, policy: await api.policy(name) });

      const probe = await execWhenReady(api, name, {
        command:
          'for u in https://api.anthropic.com/v1/models https://example.com; do printf "%s " $u; curl -s -o /dev/null -m 8 -w "%{http_code}\\n" $u || echo blocked; done; test -e ~/.yvy-secrets && echo SECRETS-PRESENT || echo no-secrets; claude --version',
        timeoutMs: 60_000,
      });
      log("probe", { name, out: probe.stdout.trim().split("\n") });
      if (!/api\.anthropic\.com (401|404|200)/.test(probe.stdout) || !/example\.com (000|blocked)/.test(probe.stdout) || /SECRETS-PRESENT/.test(probe.stdout)) {
        throw new Error(`probe failed for ${name}`);
      }
    }

    for (const name of names) {
      const side = name.startsWith("road-a") ? "A" : "B";
      await api.exec(name, { command: "mkdir -p /tmp/run", timeoutMs: 30_000 });
      const argv = claudeArgv({
        model: "sonnet",
        system: "You are one road in a test run. Answer only with the JSON the schema asks for.",
        prompt: `You are road ${side}. Imagine one ordinary moment of tomorrow evening in under 80 characters. This is fake test content.`,
        schema: {
          type: "object",
          properties: { road: { type: "string", enum: ["A", "B"] }, moment: { type: "string", maxLength: 140 } },
          required: ["road", "moment"],
          additionalProperties: false,
        },
      });
      const res = await api.exec(name, { argv, env: claudeEnv(cToken), dir: "/tmp/run", timeoutMs: 300_000 });
      const ans = parseAnswer<{ road: string; moment: string }>(res.stdout);
      const body = JSON.stringify({ name, exit: res.exitStatus, answer: ans });
      const sha = createHash("sha256").update(body).digest("hex");
      writeFileSync(join(runDir, `${side}.json`), body);
      const back = createHash("sha256").update(readFileSync(join(runDir, `${side}.json`), "utf8")).digest("hex");
      records[side] = { ok: ans.ok, exit: res.exitStatus, error: ans.error, sha256: sha, verified: sha === back };
      log("model", { name, ...(records[side] as object), stderr: res.stderr.slice(0, 300) });
    }
  } catch (e) {
    log("error", String(e).slice(0, 500));
  } finally {
    for (const name of names) {
      if (await api.get(name)) await destroyAndConfirm(api, name, log);
    }
    const left = (await api.list("road-")).map((s) => s.name);
    log("finish", { roadsLeft: left, records, forkCount: bumpForkCount(0) });
  }
}

main().catch((e) => log("crash", String(e).slice(0, 500)));
