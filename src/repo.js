import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

export const DEFAULT_IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  "coverage",
  ".turbo",
  ".cache",
  "vendor",
]);

export const LIMITS = Object.freeze({
  maxFiles: 500,
  maxSearchResults: 100,
  maxFileBytes: 512 * 1024,
  maxLineRange: 500,
  maxQueryLength: 200,
});

function clampInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function toPosix(value) {
  return value.split(path.sep).join("/");
}

export async function createRepository(rootInput = process.cwd()) {
  const root = await realpath(path.resolve(rootInput));
  const rootStat = await stat(root);
  if (!rootStat.isDirectory()) throw new Error(`Repository root is not a directory: ${root}`);

  async function resolveInside(relativePath = ".") {
    if (typeof relativePath !== "string" || relativePath.includes("\0")) {
      throw new Error("Path must be a string without NUL bytes");
    }
    if (path.isAbsolute(relativePath)) throw new Error("Absolute paths are not allowed");

    const candidate = path.resolve(root, relativePath);
    const relative = path.relative(root, candidate);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error("Path escapes the repository root");
    }

    // Resolve symlinks for existing paths and verify the real target remains inside.
    const realCandidate = await realpath(candidate);
    const realRelative = path.relative(root, realCandidate);
    if (realRelative === ".." || realRelative.startsWith(`..${path.sep}`) || path.isAbsolute(realRelative)) {
      throw new Error("Path escapes the repository root through a symlink");
    }
    return { absolute: realCandidate, relative: toPosix(realRelative || ".") };
  }

  async function walk(start = ".", limit = LIMITS.maxFiles) {
    const { absolute: startAbsolute } = await resolveInside(start);
    const startStat = await stat(startAbsolute);
    const files = [];

    async function visit(directory) {
      if (files.length >= limit) return;
      const entries = await readdir(directory, { withFileTypes: true });
      entries.sort((a, b) => a.name.localeCompare(b.name));

      for (const entry of entries) {
        if (files.length >= limit) return;
        if (entry.isDirectory() && DEFAULT_IGNORED_DIRS.has(entry.name)) continue;
        if (entry.isSymbolicLink()) continue;

        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          await visit(absolute);
        } else if (entry.isFile()) {
          const info = await stat(absolute);
          files.push({
            path: toPosix(path.relative(root, absolute)),
            size: info.size,
          });
        }
      }
    }

    if (startStat.isFile()) {
      files.push({ path: toPosix(path.relative(root, startAbsolute)), size: startStat.size });
    } else if (startStat.isDirectory()) {
      await visit(startAbsolute);
    } else {
      throw new Error("Path is neither a file nor a directory");
    }

    return files;
  }

  return {
    root,

    async listFiles({ path: requestedPath = ".", limit } = {}) {
      const safeLimit = clampInteger(limit, 200, 1, LIMITS.maxFiles);
      const files = await walk(requestedPath, safeLimit);
      return { root, count: files.length, truncated: files.length >= safeLimit, files };
    },

    async searchText({ query, path: requestedPath = ".", limit, caseSensitive = false } = {}) {
      if (typeof query !== "string" || query.length === 0) throw new Error("query is required");
      if (query.length > LIMITS.maxQueryLength) {
        throw new Error(`query exceeds ${LIMITS.maxQueryLength} characters`);
      }

      const safeLimit = clampInteger(limit, 50, 1, LIMITS.maxSearchResults);
      const files = await walk(requestedPath, LIMITS.maxFiles);
      const needle = caseSensitive ? query : query.toLowerCase();
      const results = [];

      for (const file of files) {
        if (results.length >= safeLimit) break;
        if (file.size > LIMITS.maxFileBytes) continue;

        const { absolute } = await resolveInside(file.path);
        const buffer = await readFile(absolute);
        if (buffer.includes(0)) continue; // Skip likely-binary files.

        const lines = buffer.toString("utf8").split(/\r?\n/);
        for (let index = 0; index < lines.length && results.length < safeLimit; index += 1) {
          const haystack = caseSensitive ? lines[index] : lines[index].toLowerCase();
          const column = haystack.indexOf(needle);
          if (column !== -1) {
            results.push({
              path: file.path,
              line: index + 1,
              column: column + 1,
              text: lines[index].trim().slice(0, 300),
            });
          }
        }
      }

      return { query, count: results.length, truncated: results.length >= safeLimit, results };
    },

    async readFile({ path: requestedPath, startLine = 1, endLine } = {}) {
      if (!requestedPath) throw new Error("path is required");
      const { absolute, relative } = await resolveInside(requestedPath);
      const info = await lstat(absolute);
      if (!info.isFile()) throw new Error("path is not a regular file");
      if (info.size > LIMITS.maxFileBytes) {
        throw new Error(`File exceeds ${LIMITS.maxFileBytes} byte read limit`);
      }

      const buffer = await readFile(absolute);
      if (buffer.includes(0)) throw new Error("Refusing to read a likely-binary file");

      const lines = buffer.toString("utf8").split(/\r?\n/);
      const safeStart = clampInteger(startLine, 1, 1, Math.max(1, lines.length));
      const requestedEnd = endLine === undefined ? safeStart + 199 : endLine;
      const safeEnd = clampInteger(
        requestedEnd,
        safeStart,
        safeStart,
        Math.min(lines.length, safeStart + LIMITS.maxLineRange - 1),
      );

      return {
        path: relative,
        startLine: safeStart,
        endLine: safeEnd,
        totalLines: lines.length,
        content: lines.slice(safeStart - 1, safeEnd).join("\n"),
      };
    },

    async repoSummary() {
      const files = await walk(".", LIMITS.maxFiles);
      const extensions = {};
      let totalBytes = 0;

      for (const file of files) {
        totalBytes += file.size;
        const extension = path.extname(file.path).toLowerCase() || "[none]";
        extensions[extension] = (extensions[extension] ?? 0) + 1;
      }

      const topLevel = [...new Set(files.map((file) => file.path.split("/")[0]))].sort();
      const manifests = files
        .map((file) => file.path)
        .filter((file) =>
          /(^|\/)(package\.json|pyproject\.toml|Cargo\.toml|go\.mod|composer\.json|Gemfile|pom\.xml|build\.gradle)$/.test(file),
        );

      return {
        root,
        fileCount: files.length,
        truncated: files.length >= LIMITS.maxFiles,
        totalBytes,
        topLevel,
        extensions: Object.fromEntries(
          Object.entries(extensions).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
        ),
        manifests,
        ignoredDirectories: [...DEFAULT_IGNORED_DIRS].sort(),
      };
    },
  };
}
