@AGENTS.md

## Local Machine Notes

- Use Node 22+ and npm. Install with `npm ci` from the repo root.
- The Vite dev server is `npm run dev` (default port 5173).
- Keep simulation and control code headless (`src/sim`, `src/control`, `src/metrics`) so Vitest can run without a DOM.
- Do not add runtime dependencies; the v1 sandbox is TypeScript + Canvas 2D only.
- Do not publish, deploy, or merge to `main` unless Austin explicitly asks.
