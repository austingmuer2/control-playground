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

## Universal Reliability Guardrails

1. **Units & coordinate frames:** Declare and validate units and coordinate frames against an explicit allowlist; unknown or misspelled values must fail clearly (never silent fallback). Tests must use values where a wrong unit changes the answer.
2. **No silent defaults:** Report the source of any default or fallback; missing, unmatched, or non-numeric required inputs must return a structured error (never `ok`, `None`, `NaN`, or blank).
3. **Physical impossibility & scaled tolerances:** Physically impossible results must return `fail` (not `warn` or `ok`); scale numerical tolerances to the magnitude being checked.
4. **End-to-end verification before calling work done:** Exercise real entry points (`npx`, built CLI, MCP server), confirm changed code paths actually ran, ensure tests do not wipe `dist/` build artifacts, and verify docs/MCP descriptions match actual flags and commands.
5. **Known-answer + broken-input tests:** Include known-answer tests and deliberately-broken-input tests for every new calculation.
6. **Cross-PR integration testing:** Test parallel branches merged together when multiple PRs are open.
7. **False Comfort note:** Include a short **False Comfort** note in every completion report naming what tests did *not* cover.
8. **Independent second-opinion review:** Run a read-only second-opinion review from raw inputs/outputs before merging physics, unit, or exporter changes.

## Control Playground Domain Checks

- State SI units and FLU/ENU vs. FRD/NED explicitly in every output, with allowlisted input values.
- Measure geometry from actual 3D mesh vertices (not axis-aligned bounding boxes) so rotated/vertical parts are accurate; always apply OCCT mm→m normalization on STEP files.
- Label thrust per motor consistently everywhere.
- Every sweep honors motor/ESC lag (`motorTau`).
- Advisor fixes must be physically feasible, never silently bundled, and must make the design pass when applied.
- Scale thresholds across aircraft size classes (1 kg to 50 kg).
- Verify major engine/advisor changes on Austin's real STEP models plus deliberately broken designs (keeping private `.step` files strictly local and never committing/pushing them).
