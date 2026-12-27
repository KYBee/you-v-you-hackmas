// Minimal Sprites 2 HTTP client (API version 2026-12-01).
// Paths and shapes from https://docs.fly.io/_llms/sprites-2-api.txt.

const API_VERSION = "2026-12-01";

export class SpritesError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(`${status} ${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

export interface SpriteInfo {
  id: string;
  name: string;
  status: string;
  labels: Record<string, string> | string[];
  url_settings: { auth: "sprite" | "public"; private_access?: string; services?: unknown };
  spend_limit?: { amount_cents: number | null; month_spend_cents: number | null; reached: boolean } | null;
}

export interface ServiceInfo {
  desired_state?: string;
  exposure?: string;
  process?: { argv?: string[]; shell?: string } | null;
  public_url?: string;
}

export interface ExecResult {
  exitStatus: number;
  stdout: string;
  stderr: string;
}

export type Rule = { domain?: string; address?: string; include?: string; action?: "allow" | "deny" };

export class Sprites {
  private readonly token: string;
  private readonly base: string;
  constructor(token: string, base = "https://api.sprites.dev") {
    this.token = token;
    this.base = base;
  }

  private async raw(method: string, path: string, body?: BodyInit, contentType = "application/json"): Promise<Response> {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        "sprites-api-version": API_VERSION,
        ...(body !== undefined ? { "content-type": contentType } : {}),
      },
      body,
    });
    if (res.status >= 400) {
      const text = await res.text();
      let code = "http_error";
      let message = text.slice(0, 300);
      try {
        const j = JSON.parse(text);
        code = j.code ?? j.error?.code ?? j.error ?? code;
        message = j.message ?? j.error?.message ?? message;
      } catch {}
      throw new SpritesError(res.status, String(code), String(message));
    }
    return res;
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.raw(method, path, body === undefined ? undefined : JSON.stringify(body));
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  /** NDJSON streams: returns all events, throws on an error event. */
  private async stream(method: string, path: string, body?: unknown): Promise<Record<string, any>[]> {
    const res = await this.raw(method, path, body === undefined ? undefined : JSON.stringify(body));
    const events = (await res.text())
      .split("\n")
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as Record<string, any>);
    const err = events.find((e) => e.type === "error");
    if (err) throw new SpritesError(200, err.error?.code ?? "stream_error", err.error?.message ?? JSON.stringify(err));
    return events;
  }

  async list(prefix?: string): Promise<SpriteInfo[]> {
    const out: SpriteInfo[] = [];
    let token: string | null = null;
    do {
      const q = new URLSearchParams({ max_results: "500" });
      if (prefix) q.set("prefix", prefix);
      if (token) q.set("continuation_token", token);
      const page: { sprites: SpriteInfo[]; has_more: boolean; next_continuation_token: string | null } = await this.json(
        "GET",
        `/v1/sprites?${q}`,
      );
      out.push(...page.sprites);
      token = page.has_more ? page.next_continuation_token : null;
    } while (token);
    return out;
  }

  async get(name: string): Promise<SpriteInfo | null> {
    try {
      return await this.json<SpriteInfo>("GET", `/v1/sprites/${enc(name)}`);
    } catch (e) {
      if (e instanceof SpritesError && e.status === 404) return null;
      throw e;
    }
  }

  async fork(source: string, checkpoint: string, newName: string): Promise<SpriteInfo> {
    const events = await this.stream("POST", `/v1/sprites/${enc(source)}/fork`, { id: checkpoint, new_sprite_name: newName });
    const done = events.find((e) => e.type === "fork");
    if (!done) throw new SpritesError(200, "fork_incomplete", "no fork event");
    return done.sprite as SpriteInfo;
  }

  async destroy(name: string): Promise<void> {
    try {
      await this.raw("DELETE", `/v1/sprites/${enc(name)}`);
    } catch (e) {
      if (e instanceof SpritesError && e.status === 404) return;
      throw e;
    }
  }

  async automations(name: string): Promise<unknown[]> {
    return (await this.json<{ data: unknown[] }>("GET", `/v1/sprites/${enc(name)}/automations`)).data;
  }

  async services(name: string): Promise<Record<string, ServiceInfo>> {
    return (await this.json<{ data: Record<string, ServiceInfo> }>("GET", `/v1/sprites/${enc(name)}/services`)).data;
  }

  async policy(name: string): Promise<{ rules: Rule[] }> {
    return this.json("GET", `/v1/sprites/${enc(name)}/policy/network`);
  }

  async setPolicy(name: string, rules: Rule[]): Promise<{ rules: Rule[] }> {
    return this.json("POST", `/v1/sprites/${enc(name)}/policy/network`, { rules });
  }

  async setSpendLimit(name: string, cents: number): Promise<void> {
    await this.stream("PUT", `/v1/sprites/${enc(name)}`, { spend_limit: { amount_cents: cents } });
  }

  async writeFile(name: string, path: string, data: string | Uint8Array, mode = "0600"): Promise<void> {
    const q = new URLSearchParams({ path, mode, mkdirParents: "true" });
    await this.raw("PUT", `/v1/sprites/${enc(name)}/fs/write?${q}`, data as BodyInit, "application/octet-stream");
  }

  async exec(
    name: string,
    req: { argv?: string[]; command?: string; env?: Record<string, string>; dir?: string; timeoutMs?: number },
  ): Promise<ExecResult> {
    const events = await this.stream("POST", `/v1/sprites/${enc(name)}/exec`, {
      argv: req.argv,
      command: req.command,
      env: req.env,
      dir: req.dir,
      timeout_ms: req.timeoutMs ?? 120_000,
      stream: false,
    });
    const done = events.find((e) => e.type === "exec");
    if (!done) throw new SpritesError(200, "exec_incomplete", "no exec event");
    return { exitStatus: Number(done.exit_status), stdout: String(done.stdout ?? ""), stderr: String(done.stderr ?? "") };
  }
}

function enc(s: string): string {
  return encodeURIComponent(s);
}
