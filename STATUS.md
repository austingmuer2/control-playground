# STATUS

## Current stage

v4 Deterministic VTOL Pre-Flight Sanity Checker in progress on `cursor/v4-vtol-preflight-checker-2166`, targeting `main`.

## Repo

- URL: https://github.com/austingmuer2/control-playground
- Live URL: TBD — awaiting explicit deploy approval
- v1 PR: https://github.com/austingmuer2/control-playground/pull/1
- v2 PR: https://github.com/austingmuer2/control-playground/pull/2
- v3 PR: https://github.com/austingmuer2/control-playground/pull/3
- v4 PR: https://github.com/austingmuer2/control-playground/pull/4

## v4 milestone checklist

- [x] Empty vs loaded CG and static pitch stability margin from CAD wing/tail geometry
- [x] 3D prop-to-wing / prop-to-airframe / pusher-to-ground clearance
- [x] Wing-in-hover crosswind gust drag and pitching/weathercock torque
- [x] `compare` CLI subcommand and `compare_revisions` MCP tool
- [x] `SKILL.md`, `llms.txt`, and `README.md` updated for v4
- [x] typecheck, lint, test, and build passing on the v4 branch
- [x] Real-CAD edge cases: prop-disc Z-band clearance, V-tail effective horizontal area, tailsitter Z-axis stability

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

- `npm run typecheck`, `npm run lint`, `npm test` (87/87), and `npm run build` passed on the v4 branch.
- CLI smoke: `analyze-cad` on `fixtures/cad/quad-layout.step` and `compare` of that fixture against itself produced a deterministic unchanged revision table.

## Key technical decisions

- STEP import uses `occt-import-js` WASM; STL/OBJ/GLB parsers are pure TypeScript.
- OCCT tessellation is requested in millimetres, then converted to SI metres.
- CAD mass defaults to uniform density scaled to `totalMassKg` unless per-part masses are supplied.
- Static margin uses CAD wing/tail boxes, 25% MAC aerodynamic centers, and tail-volume NP estimates with a ±5% MAC uncertainty band.
- Empty CG drops payload/cargo/gimbal/camera/sensor parts or `spec.payloadPartNames`.
- Hover gusts on winged VTOL layouts apply CAD wing/tail drag and pitching/weathercock torque on the 240 Hz RK4 plant.
- 3D allocation maps onto the existing 240 Hz planar RK4 plant for headless stress and envelope sweeps.
- Replay URLs serialize the mapped plant plus verdict fields; nothing is published without approval.

## Open blockers / next steps

- v4 PR review.
- Merge to `main` awaits Austin's explicit go-ahead.
- Public deploy awaits Austin's explicit go-ahead.
