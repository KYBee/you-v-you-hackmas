// Runs on the Mac mini. Talks to Sprites through the local `fly` login
// (option B: the Mac mini runs the trial steps and the scoring, and forks and
// deletes roads; court-main reads the calendar, makes the model calls and keeps
// the records).

import { spawn } from "node:child_process";

export const ORG = process.env.FLY_ORG || "personal";

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function fly(args: string[], input?: string, timeoutMs = 300_000): Promise<RunResult> {
  return new Promise((resolve) => {
    const p = spawn("fly", args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => p.kill("SIGTERM"), timeoutMs);
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
    if (input !== undefined) p.stdin.end(input);
    else p.stdin.end();
  });
}

/**
 * Pipes `cat <file>` on court-main straight into a command on a road.
 * Used for the Claude token: it passes through this process's pipes only,
 * is never stored on the Mac or the road, and never printed.
 */
export function pipeSecret(secretPath: string, road: string, command: string[], timeoutMs = 300_000): Promise<RunResult> {
  return new Promise((resolve) => {
    const src = spawn("fly", ["sprites", "exec", "-o", ORG, "-s", "court-main", "--", "cat", secretPath], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    const dst = spawn("fly", ["sprites", "exec", "-o", ORG, "-s", road, "--", ...command], { stdio: ["pipe", "pipe", "pipe"] });
    src.stdout.pipe(dst.stdin);
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      src.kill("SIGTERM");
      dst.kill("SIGTERM");
    }, timeoutMs);
    dst.stdout.on("data", (d) => (stdout += d));
    dst.stderr.on("data", (d) => (stderr += d));
    dst.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr: stderr.replace(/sk-ant-[\w-]+/g, "<hidden>") });
    });
  });
}

function jsonPart(text: string): string {
  const i = text.search(/[[{]/);
  return i >= 0 ? text.slice(i) : "";
}

export class FlyApiError extends Error {
  readonly body: string;
  constructor(msg: string, body: string) {
    super(msg);
    this.body = body;
  }
  get notFound(): boolean {
    return /not_found|not found/i.test(this.body);
  }
}

/** Sprites HTTP API through `fly sprites api` (auth comes from the fly login). */
export class FlyApi {
  async call(method: string, path: string, body?: unknown, sprite?: string): Promise<string> {
    const args = ["sprites", "api", "-o", ORG];
    if (sprite) args.push("-s", sprite);
    args.push(path, "-X", method);
    if (body !== undefined) args.push("-H", "Content-Type: application/json", "--data-binary", "@-");
    const r = await fly(args, body === undefined ? undefined : JSON.stringify(body));
    const out = jsonPart(r.stdout);
    if (r.code !== 0) throw new FlyApiError(`${method} ${path} failed (${r.code}): ${out.slice(0, 200)}`, out);
    return out;
  }

  async json<T>(method: string, path: string, body?: unknown, sprite?: string): Promise<T> {
    const t = await this.call(method, path, body, sprite);
    return (t ? JSON.parse(t) : undefined) as T;
  }

  async listNames(prefix?: string): Promise<string[]> {
    const q = prefix ? `?prefix=${encodeURIComponent(prefix)}&max_results=500` : "?max_results=500";
    const r = await this.json<{ sprites: { name: string }[] }>("GET", `/v1/sprites${q}`);
    return r.sprites.map((s) => s.name);
  }

  async get(name: string): Promise<any | null> {
    try {
      return await this.json("GET", `/v1/sprites/${name}`);
    } catch (e) {
      if (e instanceof FlyApiError && e.notFound) return null;
      throw e;
    }
  }
}
