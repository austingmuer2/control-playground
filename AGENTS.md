# AGENTS.md

## Purpose & scope

Control Playground is an AI-first aircraft design-validation tool. v4 adds deterministic VTOL pre-flight checks: empty vs loaded static pitch margin, 3D prop clearance, wing-in-hover gust loads, and CAD revision compare, on top of the v3 STEP/mesh CAD analyzer, CLI, MCP server, and `?mode=replay` viewer.

Out of scope: private flight code, auto-merging, and unapproved public deploys.

## Repo layout

- `src/cad/` — STEP (`occt-import-js`), STL, OBJ, GLB, mass properties, layout detection, static margin, prop clearance
- `src/analysis/` — chokepoints, 3D allocation, VTOL, hover-gust aero, envelope, compare, verdict
- `src/cli/` — `control-playground` JSON CLI
- `src/mcp/` — `control-playground-mcp` stdio server
- `src/sim/` — planar plant, RK4, wind, actuators, sensors, faults, lockstep Arena runner, vehicle/scenario presets
- `src/control/` — cascaded PID, attitude-priority mixer, DARE LQR/LQI, constrained MPC, QP solver
- `src/advisor/` — headless Stress Suite, diagnosis, and suggested fixes
- `src/metrics/` — signed-projection and per-axis step-response tracker
- `src/math/` — dense linear algebra and seeded PRNG
- `src/render/` — Canvas 2D arena overlays and rolling plots
- `src/ui/` — controls, formatting, URL config serialization
- `src/main.ts` — app bootstrap
- `tests/` — Vitest unit tests
- `fixtures/cad/` — STEP fixtures
- `SKILL.md` / `llms.txt` — agent handoff kit
- `index.html` — browser entry
- `.github/workflows/ci.yml` — typecheck, lint, test, web build, CLI/MCP build
- `.github/workflows/pages.yml` — GitHub Pages deploy of the Vite browser app

## Commands

```bash
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run build:cli
npx control-playground analyze-cad fixtures/cad/cube-10mm.step
```

## Agent handoff

1. Read `SKILL.md`.
2. If the CAD file is `.ipt`, return the Inventor STEP export steps.
3. Run `analyze-cad`, then `stress-suite`, `failure-envelope`, `suggest-changes`, `compare` when two revisions exist, and `replay-url`.
4. Give the user the JSON verdict and the `?mode=replay` link.

### OpenAI Codex

```bash
npm ci && npm run build:cli
codex
```

Point Codex at `SKILL.md` and the CAD path. Optional MCP: `node dist/mcp-server.js`.

### Claude Code

```bash
npm ci && npm run build:cli
claude mcp add control-playground -- node dist/mcp-server.js
```

## Permanent workflow rules

- Always work on a feature branch and open a PR.
- Never merge to `main`, push directly to `main`, or publish/deploy publicly without the owner's explicit go-ahead.
- Never pull in private or partner code from other repos.
- Keep `STATUS.md` updated at the end of every milestone or PR.
