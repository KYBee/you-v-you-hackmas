// Calls Claude Code non-interactively with every tool, MCP server, slash
// command and auto-loaded setting turned off (brief §4-5). The answer must
// come back as structured JSON matching the schema; anything else is a failure.

export const CLAUDE_CODE_VERSION = "2.1.286";

export type ModelName = "sonnet" | "opus";

export function claudeArgv(opts: { model: ModelName; system: string; prompt: string; schema: object }): string[] {
  return [
    "claude",
    "-p",
    "--model",
    opts.model,
    "--tools",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    '{"mcpServers":{}}',
    "--disable-slash-commands",
    "--setting-sources",
    "",
    "--safe-mode",
    "--no-session-persistence",
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(opts.schema),
    "--system-prompt",
    opts.system,
    opts.prompt,
  ];
}

/** Env for one run. The token only ever lives in this object, never in a file on a road. */
export function claudeEnv(token: string): Record<string, string> {
  return {
    CLAUDE_CODE_OAUTH_TOKEN: token,
    DISABLE_AUTOUPDATER: "1",
    DISABLE_TELEMETRY: "1",
    DISABLE_ERROR_REPORTING: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
}

export interface ModelAnswer<T> {
  ok: boolean;
  data: T | null;
  error: string | null;
  costUsd: number | null;
}

/** Parses `--output-format json` output. No structured answer or an error flag = failure. */
export function parseAnswer<T>(stdout: string): ModelAnswer<T> {
  let j: any;
  try {
    j = JSON.parse(stdout.trim().split("\n").filter(Boolean).at(-1) ?? "");
  } catch {
    return { ok: false, data: null, error: "output is not JSON", costUsd: null };
  }
  const costUsd = typeof j.total_cost_usd === "number" ? j.total_cost_usd : null;
  if (j.is_error) return { ok: false, data: null, error: String(j.subtype ?? j.result ?? "error"), costUsd };
  if (j.structured_output === undefined || j.structured_output === null) {
    return { ok: false, data: null, error: "no structured answer", costUsd };
  }
  return { ok: true, data: j.structured_output as T, error: null, costUsd };
}
