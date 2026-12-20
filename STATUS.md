# STATUS

## Current stage

v3 AI-first headless engine in progress on `cursor/v3-ai-first-headless-engine-ecb5`, targeting `main`.

## Repo

- URL: https://github.com/austingmuer2/control-playground
- Live URL: TBD — awaiting explicit deploy approval
- v1 PR: https://github.com/austingmuer2/control-playground/pull/1
- v2 PR: https://github.com/austingmuer2/control-playground/pull/2

## v3 milestone checklist

- [x] STEP/STL/OBJ/GLB CAD analyzer with mass, CG, inertia, units, and layout detection
- [x] IPT proprietary-format error with Inventor STEP export steps
- [x] 3D allocation, motor-out survivability, VTOL wing-loading, failure-envelope sweep, JSON verdict
- [x] CLI `control-playground` and stdio MCP server `control-playground-mcp`
- [x] `SKILL.md`, `llms.txt`, Codex / Claude Code handoff notes
- [x] `?mode=replay` viewer with Verdict Banner and collapsible Manual Sandbox
- [x] CI typecheck, lint, test, web build, CLI/MCP build and smoke

## v2.1 milestone checklist

- [x] Fixed desktop cockpit: pinned Arena, diagnosis strip, and plots; tabbed right dock
- [x] Official engineering labels with `?` tooltips
- [x] Live What's Happening diagnosis strip
- [x] Headless 4-test Stress Suite, classification, quantified fixes, Apply & Re-Test, Undo

## v2 milestone checklist

- [x] Live overshoot uses signed projection; per-axis X/Z metrics
- [x] Parametric vehicle builder, chokepoints, lockstep Arena, faults, shareable URLs

## v1 milestone checklist

- [x] Project Repo Starter baseline
- [x] Planar 2D quadrotor PID sandbox (PR #1)

## Verification

- `npm run typecheck`, `npm run lint`, `npm test` (66/66), and `npm run build` after the advisor iteration-benchmark fixes.
- Replay viewer: default sandbox remains intact; `?mode=replay` shows the Verdict Banner and hides sliders until Manual Sandbox is opened.

## Key technical decisions

- STEP import uses `occt-import-js` WASM; STL/OBJ/GLB parsers are pure TypeScript.
- OCCT tessellation is requested in millimetres, then converted to SI metres.
- CAD mass defaults to uniform density scaled to `totalMassKg` unless per-part masses are supplied.
- 3D allocation maps onto the existing 240 Hz planar RK4 plant for headless stress and envelope sweeps.
- Replay URLs serialize the mapped plant plus verdict fields; nothing is published without approval.

## Open blockers / next steps

- v3 PR review.
- Merge to `main` awaits Austin's explicit go-ahead.
- Public deploy awaits Austin's explicit go-ahead.
