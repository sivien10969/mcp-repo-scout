import { createRepository } from "./repo.js";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const TOOLS = [
  {
    name: "list_files",
    description: "List repository files under a relative path. Ignores .git, node_modules, build output, symlinks, and other generated directories.",
    annotations: READ_ONLY,
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", default: ".", description: "Relative directory or file path inside the repository." },
        limit: { type: "integer", minimum: 1, maximum: 500, default: 200 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search_text",
    description: "Search UTF-8 text files for a literal string and return bounded line-level matches.",
    annotations: READ_ONLY,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 200 },
        path: { type: "string", default: "." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
        caseSensitive: { type: "boolean", default: false },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "read_file",
    description: "Read a bounded line range from a UTF-8 text file inside the repository.",
    annotations: READ_ONLY,
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        startLine: { type: "integer", minimum: 1, default: 1 },
        endLine: { type: "integer", minimum: 1 },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "repo_summary",
    description: "Summarize repository size, top-level entries, file extensions, manifests, and ignored directories.",
    annotations: READ_ONLY,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

function result(id, value) {
  return { jsonrpc: "2.0", id, result: value };
}

function error(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

export async function createMcpHandler(root = process.cwd()) {
  const repository = await createRepository(root);

  async function callTool(name, args = {}) {
    switch (name) {
      case "list_files":
        return repository.listFiles(args);
      case "search_text":
        return repository.searchText(args);
      case "read_file":
        return repository.readFile(args);
      case "repo_summary":
        return repository.repoSummary();
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  return async function handle(message) {
    if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      return error(message?.id, -32600, "Invalid Request");
    }

    const isNotification = message.id === undefined;

    try {
      switch (message.method) {
        case "initialize":
          return result(message.id, {
            protocolVersion: message.params?.protocolVersion ?? "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "mcp-repo-scout", version: "0.1.0" },
          });
        case "notifications/initialized":
        case "notifications/cancelled":
          return null;
        case "ping":
          return isNotification ? null : result(message.id, {});
        case "tools/list":
          return result(message.id, { tools: TOOLS });
        case "tools/call": {
          const name = message.params?.name;
          const args = message.params?.arguments ?? {};
          try {
            const value = await callTool(name, args);
            return result(message.id, {
              content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
              structuredContent: value,
              isError: false,
            });
          } catch (toolError) {
            return result(message.id, {
              content: [{ type: "text", text: toolError.message }],
              isError: true,
            });
          }
        }
        default:
          return isNotification ? null : error(message.id, -32601, `Method not found: ${message.method}`);
      }
    } catch (handlerError) {
      return isNotification ? null : error(message.id, -32603, handlerError.message);
    }
  };
}
