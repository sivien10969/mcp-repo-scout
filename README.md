# MCP Repo Scout

[![MCP Repo Scout MCP server](https://glama.ai/mcp/servers/sivien10969/mcp-repo-scout/badges/score.svg)](https://glama.ai/mcp/servers/sivien10969/mcp-repo-scout) [![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/sivien10969/mcp-repo-scout) [![M8ven Score](https://m8ven.ai/badge/mcp/sivien10969-mcp-repo-scout-qtn3ea?v=48b7bfb95043086f535224ba477b101b)](https://m8ven.ai/mcp/sivien10969-mcp-repo-scout-qtn3ea?s=readme)

Zero-dependency [Model Context Protocol](https://modelcontextprotocol.io/) stdio server that gives AI coding agents safe, read-only repository context.

Repo Scout is designed for the common agent workflow of orienting in an unfamiliar codebase without granting shell, write, or unrestricted filesystem access. It exposes four bounded tools over JSON-RPC:

| Tool | Purpose |
| --- | --- |
| `list_files` | List files under a relative path |
| `search_text` | Literal text search with line/column results |
| `read_file` | Read a bounded line range from a UTF-8 file |
| `repo_summary` | Summarize size, extensions, top-level entries, and manifests |

## Quickstart

Requirements: Node.js 20 or newer. There are no runtime dependencies.

```bash
git clone https://github.com/sivien10969/mcp-repo-scout.git
cd mcp-repo-scout
npm test
npm run smoke
node ./src/cli.js --root=/absolute/path/to/your/repository
```

The server speaks newline-delimited JSON-RPC 2.0 on stdin/stdout. Logs are not written to stdout, so stdout remains reserved for MCP messages.

## MCP client configuration

Adapt [`examples/mcp-config.json`](examples/mcp-config.json):

```json
{
  "mcpServers": {
    "repo-scout": {
      "command": "node",
      "args": [
        "/absolute/path/to/mcp-repo-scout/src/cli.js",
        "--root=/absolute/path/to/your/repository"
      ]
    }
  }
}
```

If `--root` is omitted, the server uses its current working directory.

> The npm package is published: `npx mcp-repo-scout --root=/path/to/repo` works,
> or use the git clone above and point your MCP client at `src/cli.js` with `node`.

## Docker

```bash
git clone https://github.com/sivien10969/mcp-repo-scout.git
cd mcp-repo-scout
docker build -t mcp-repo-scout .
docker run --rm -i -v "$PWD:/workspace:ro" mcp-repo-scout
```

Mount the repository you want to expose at `/workspace` (read-only
recommended); the container entrypoint serves it over stdio.

## Registry metadata

- `server.json` — official MCP Registry server metadata
  (`io.github.sivien10969/mcp-repo-scout`) referencing the published npm
  package; listed in the official MCP Registry as active.
- `glama.json` — Glama maintainer metadata.
- `package.json` carries the matching `mcpName` field required for
  registry ownership verification.

## Security model

Repo Scout is read-only by design:

- The repository root is resolved once at startup.
- Tool paths must be relative; absolute paths are rejected.
- `..` traversal is rejected.
- Existing paths are resolved with `realpath`, and symlinks escaping the root are rejected.
- Directory traversal skips symlinks and generated/VCS directories including `.git` and `node_modules`.
- File reads are limited to 512 KiB and 500 lines per call.
- File listing is limited to 500 entries; search returns at most 100 matches.
- Likely-binary files containing NUL bytes are skipped or rejected.
- Search is literal text only; user input is never compiled as a regular expression or passed to a shell.

This server does not execute code, modify files, access the network, or expose environment variables.

## Tool examples

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"search_text","arguments":{"query":"createServer","limit":20}}}
```

## Development

```bash
npm test
npm run smoke
```

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
