import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const child = spawn(process.execPath, [path.join(root, "src/cli.js"), `--root=${root}`], {
  stdio: ["pipe", "pipe", "inherit"],
});

const messages = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 2, method: "tools/list" },
  {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "repo_summary", arguments: {} },
  },
];

let output = "";
child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  output += chunk;
});

for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`);
child.stdin.end();

await new Promise((resolve, reject) => {
  child.on("error", reject);
  child.on("close", resolve);
});

const responses = output.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
if (responses.length !== 3) throw new Error(`Expected 3 responses, received ${responses.length}`);
if (responses[1].result.tools.length !== 4) throw new Error("Expected four MCP tools");
console.log(JSON.stringify(responses, null, 2));
