# STATUS

## Current stage

v4, GitHub Pages, and the ArduPilot/Gazebo `export` handoff (PR #9) are on `main`. Issue #8 AI-discoverability package and Replay Design Digest are on `cursor/ai-discoverability-replay-digest-990b` (PR #10), merged with `origin/main`.

## Repo

- URL: https://github.com/austingmuer2/control-playground
- Live URL: https://austingmuer2.github.io/control-playground/ (after this Pages PR merges to `main`)
- v1 PR: https://github.com/austingmuer2/control-playground/pull/1
- v2 PR: https://github.com/austingmuer2/control-playground/pull/2
- v3 PR: https://github.com/austingmuer2/control-playground/pull/3
- v4 PR: https://github.com/austingmuer2/control-playground/pull/4
- Pages PR: https://github.com/austingmuer2/control-playground/pull/5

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

## Issue #8 checklist

- [x] `public/llms.txt` published agent guide covering pre-SITL use, CLI/MCP workflow, and JSON examples
- [x] MCP tool descriptions state when to call each tool and what it returns
- [x] README agent quickstart with copy-paste MCP / CLI setup
- [x] `?mode=replay` Design Digest banner with verdict, thrust margin, CG status, worst gust/fault, and takeaway
- [x] Tests for `llms.txt` build output, MCP metadata, and digest rendering
- [x] `npm test` builds `llms.txt` into a temp outDir and leaves `dist/cli.js` / `dist/mcp-server.js` intact
- [x] `llms.txt` and README document PR #9 `export` / `export_handoff` flags

## GitHub Pages checklist

- [x] Vite `base` is `/control-playground/` for the Pages build and `/` for local `dev` / `preview`
- [x] `.github/workflows/pages.yml` deploys `dist/` on push to `main` and `workflow_dispatch`
- [x] README Live Demo link points at the Pages URL

## Verification

- Issue #8 branch after merging PR #9: `npm run typecheck`, `npm run lint`, `npm test` (121/121), `npm run build:cli`, and `GITHUB_PAGES=true npm run build` passed. `tests/mcp-metadata.test.ts` covers `export_handoff`. After `npm run build:cli`, `npm test` leaves `dist/cli.js` and `dist/mcp-server.js` in place. `dist/llms.txt` is emitted for `/control-playground/llms.txt`.
- `?mode=replay` Design Digest shows Pass/Warn/Fail, thrust margin, CG status, worst gust/fault, and a 1–2 line takeaway on desktop and mobile.
- `npm run typecheck`, `npm run lint`, `npm test` (87/87), and `npm run build` passed on the Pages branch.
- Pages production build (`GITHUB_PAGES=true`) emits `/control-playground/assets/...` URLs in `dist/index.html`. Local `npm run build` still emits `/assets/...`.
- Browser check: the Pages build loads at `/control-playground/` with styled arena, Design Check, tabs, and `?mode=replay`. Local `npm run preview` and `npm run dev` load at `/`.
- CLI smoke: `analyze-cad` on `fixtures/cad/quad-layout.step` and `compare` of that fixture against itself produced a deterministic unchanged revision table.

## Key technical decisions

- STEP import uses `occt-import-js` WASM; STL/OBJ/GLB parsers are pure TypeScript.
- OCCT tessellation is requested in millimetres, then converted to SI metres.
- CAD mass defaults to uniform density scaled to `totalMassKg` unless per-part masses are supplied.
- Static margin uses CAD wing/tail boxes, 25% MAC aerodynamic centers, and tail-volume NP estimates with a ±5% MAC uncertainty band.
- Empty CG drops payload/cargo/gimbal/camera/sensor parts or `spec.payloadPartNames`.
- Hover gusts on winged VTOL layouts apply CAD wing/tail drag and pitching/weathercock torque on the 240 Hz RK4 plant.
- 3D allocation maps onto the existing 240 Hz planar RK4 plant for headless stress and envelope sweeps.
- Replay URLs serialize the mapped plant plus verdict fields.
- GitHub Pages builds set `GITHUB_PAGES=true` so hashed assets resolve under `/control-playground/`. Local Vite stays at `/`.

## Export handoff checklist

- [x] CLI `export` and MCP `export_handoff` accept a design config or analyzed CAD result
- [x] Formats: `ardupilot-params`, `gazebo-sdf`, `all`
- [x] Refuse missing or non-physical mass, CG, inertia, or rotor layout with `validation_status`
- [x] ArduPilot `.param` + JSON metadata labeled `# REVIEW BEFORE FLIGHT` / pre-SITL baseline
- [x] Gazebo SDF `<inertial>` and rotor `<pose>` blocks in SI units with FLU/ENU vs FRD/NED stated
- [x] typecheck, lint, test (107/107), and build passing on the export branch
- [x] Audit fixes: strict units/frames, unhoverable refusal, XML comment sanitizing, typed thrust/spin checks, relative PD inertia, MCP Call/Returns + outDir

## Open blockers / next steps

- Review PR #10. Do not merge to `main` without the owner's explicit go-ahead.
