#!/usr/bin/env node
import readline from "node:readline";
import { createMcpHandler } from "./server.js";

const rootArgument = process.argv.find((arg) => arg.startsWith("--root="))?.slice("--root=".length);
const positionalRoot = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
const handler = await createMcpHandler(rootArgument ?? positionalRoot ?? process.cwd());

const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

for await (const line of lines) {
  if (!line.trim()) continue;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`);
    continue;
  }

  const response = await handler(message);
  if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
}
