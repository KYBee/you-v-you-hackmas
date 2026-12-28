// Runs one model job on a road or on court-main.
// usage: node run-job.mjs <job.json>   (the Claude token arrives on stdin and lives only in this process)
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

let token = "";
for await (const c of process.stdin) token += c;
token = token.trim();
const job = JSON.parse(readFileSync(process.argv[2], "utf8"));
const argv = [
  "-p", "--model", job.model, "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
  "--disable-slash-commands", "--setting-sources", "", "--safe-mode", "--no-session-persistence",
  "--output-format", "json", "--json-schema", JSON.stringify(job.schema), "--system-prompt", job.system, job.prompt,
];
const env = {
  PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8", USER: process.env.USER ?? "",
  DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1",
  DISABLE_ERROR_REPORTING: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
};
// No token on stdin (local offline checks on the Mac) = use the local login.
if (token) env.CLAUDE_CODE_OAUTH_TOKEN = token;
token = "";
const p = spawn("claude", argv, { env, cwd: "/tmp", stdio: ["ignore", "inherit", "pipe"] });
let err = "";
p.stderr.on("data", (d) => (err += d));
p.on("close", (code) => {
  if (code !== 0) process.stderr.write(err.replace(/sk-ant-[\w-]+/g, "<hidden>").slice(-500));
  process.exit(code ?? 1);
});
