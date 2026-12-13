import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRepository } from "../src/repo.js";
import { createMcpHandler } from "../src/server.js";

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "mcp-repo-scout-"));
  await mkdir(path.join(root, "src"));
  await mkdir(path.join(root, "node_modules", "ignored"), { recursive: true });
  await mkdir(path.join(root, ".git"));
  await writeFile(path.join(root, "package.json"), '{"name":"fixture"}\n');
  await writeFile(path.join(root, "src", "index.js"), "const answer = 42;\nconsole.log(answer);\n");
  await writeFile(path.join(root, "node_modules", "ignored", "index.js"), "secret needle\n");
  await writeFile(path.join(root, ".git", "config"), "secret needle\n");
  return root;
}

test("lists files while ignoring generated and VCS directories", async () => {
  const repository = await createRepository(await fixture());
  const result = await repository.listFiles();
  assert.deepEqual(result.files.map((file) => file.path), ["package.json", "src/index.js"]);
});

test("searches text with line and column metadata", async () => {
  const repository = await createRepository(await fixture());
  const result = await repository.searchText({ query: "answer" });
  assert.equal(result.count, 2);
  assert.deepEqual(result.results[0], {
    path: "src/index.js",
    line: 1,
    column: 7,
    text: "const answer = 42;",
  });
});

test("does not search ignored directories", async () => {
  const repository = await createRepository(await fixture());
  const result = await repository.searchText({ query: "secret needle" });
  assert.equal(result.count, 0);
});

test("reads bounded line ranges", async () => {
  const repository = await createRepository(await fixture());
  const result = await repository.readFile({ path: "src/index.js", startLine: 2, endLine: 2 });
  assert.equal(result.content, "console.log(answer);");
  assert.equal(result.totalLines, 3);
});

test("rejects traversal and absolute paths", async () => {
  const repository = await createRepository(await fixture());
  await assert.rejects(() => repository.readFile({ path: "../outside.txt" }), /escapes/);
  await assert.rejects(() => repository.readFile({ path: "/etc/passwd" }), /Absolute/);
});

test("rejects symlinks that escape the repository", async () => {
  const root = await fixture();
  const outside = await mkdtemp(path.join(os.tmpdir(), "mcp-repo-scout-outside-"));
  await writeFile(path.join(outside, "secret.txt"), "outside\n");
  await symlink(path.join(outside, "secret.txt"), path.join(root, "escape.txt"));
  const repository = await createRepository(root);
  await assert.rejects(() => repository.readFile({ path: "escape.txt" }), /symlink/);
});

test("summarizes manifests and extensions", async () => {
  const repository = await createRepository(await fixture());
  const summary = await repository.repoSummary();
  assert.equal(summary.fileCount, 2);
  assert.deepEqual(summary.manifests, ["package.json"]);
  assert.equal(summary.extensions[".js"], 1);
});

test("implements MCP initialize, tools/list, and tools/call", async () => {
  const handler = await createMcpHandler(await fixture());
  const initialized = await handler({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2024-11-05" },
  });
  assert.equal(initialized.result.serverInfo.name, "mcp-repo-scout");

  const listed = await handler({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.deepEqual(
    listed.result.tools.map((tool) => tool.name),
    ["list_files", "search_text", "read_file", "repo_summary"],
  );

  const called = await handler({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "search_text", arguments: { query: "console" } },
  });
  assert.equal(called.result.isError, false);
  assert.equal(called.result.structuredContent.count, 1);
});
