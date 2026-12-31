// Reads the answer of one model run. scripts/run-job.mjs starts Claude Code with every tool,
// MCP server, slash command and auto-loaded setting turned off (brief §4-5); the answer must
// come back as structured JSON matching the schema, and anything else is a failure.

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
  if (typeof j !== "object" || j === null) return { ok: false, data: null, error: "output is not a JSON object", costUsd: null };
  const costUsd = typeof j.total_cost_usd === "number" ? j.total_cost_usd : null;
  if (j.is_error) return { ok: false, data: null, error: String(j.subtype ?? j.result ?? "error"), costUsd };
  if (j.structured_output === undefined || j.structured_output === null) {
    return { ok: false, data: null, error: "no structured answer", costUsd };
  }
  return { ok: true, data: j.structured_output as T, error: null, costUsd };
}
