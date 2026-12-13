# Contributing

Thanks for improving MCP Repo Scout.

## Development

Requirements: Node.js 20 or newer.

```bash
npm test
npm run smoke
```

## Pull requests

- Keep the zero-runtime-dependency design unless a dependency is essential and justified.
- Preserve the read-only security model.
- Add tests for path handling, limits, ignored directories, and protocol behavior.
- Update README examples when tool schemas or limits change.
- Do not commit secrets or private repository contents.

Security-sensitive changes should explain the threat model and include regression tests.
