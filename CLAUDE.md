@AGENTS.md

## Local Machine Notes

- Use Node 22+ and npm. Install with `npm ci` from the repo root.
- The Vite dev server is `npm run dev` (default port 5173).
- Keep simulation, CAD, analysis, CLI, and MCP code headless so Vitest can run without a DOM.
- Runtime CAD import uses `occt-import-js` (OpenCASCADE WASM). Mesh parsers are pure TypeScript.
- Build the CLI and MCP server with `npm run build:cli` (`dist/cli.js`, `dist/mcp-server.js`).
- Claude Code setup: `claude mcp add control-playground -- node dist/mcp-server.js`. Follow `SKILL.md` from a `.step` file through verdict + replay URL.
- Do not publish, deploy, or merge to `main` unless Austin explicitly asks.
