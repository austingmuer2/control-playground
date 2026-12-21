# Control Playground

**Live Demo:** [https://austingmuer2.github.io/control-playground/](https://austingmuer2.github.io/control-playground/)

AI-first aircraft design-validation tool. Give an agent this repo and a 3D CAD file (`.step`, `.stp`, `.stl`, `.obj`, or `.glb`) to extract mass/CG/inertia, detect physical chokepoints, run deterministic VTOL pre-flight geometry checks, headless stress tests and failure-envelope sweeps, get quantified design fixes, diff CAD revisions, and open a visual replay link.

v4 keeps the v3 CAD analyzer, CLI, MCP server, and replay viewer, and adds empty vs loaded static pitch margin, 3D prop clearance, wing-in-hover gust loads, and a `compare` command.

## Use with an AI Agent (MCP / CLI)

Point Claude Code, Cursor, Grok Bot, Codex, or any MCP/CLI agent at this repo and a CAD file. Agents can also read [`/llms.txt`](https://austingmuer2.github.io/control-playground/llms.txt) on the live site.

```bash
npm ci
npm run build:cli
```

CLI workflow (`analyze -> sweep -> compare -> export`):

```bash
npx control-playground analyze-cad path/to/airframe.step --spec spec.json
npx control-playground stress-suite --cad path/to/airframe.step --spec spec.json
npx control-playground failure-envelope --cad path/to/airframe.step --spec spec.json
npx control-playground compare rev-a.step rev-b.step --spec-a specA.json --spec-b specB.json
npx control-playground export --cad path/to/airframe.step --spec spec.json --format all --out sitl-handoff
npx control-playground replay-url --cad path/to/airframe.step --spec spec.json --base-url http://localhost:5173/
```

`export` accepts `--cad`, `--analysis cad.json`, or `--design design.json`, plus `--format ardupilot-params|gazebo-sdf|all` and `--out <dir>`.

MCP stdio server:

```bash
node dist/mcp-server.js
```

Claude Code:

```bash
claude mcp add control-playground -- node dist/mcp-server.js
```

Cursor / generic MCP config:

```json
{
  "mcpServers": {
    "control-playground": {
      "command": "node",
      "args": ["dist/mcp-server.js"]
    }
  }
}
```

MCP tools: `analyze_airframe` → `run_stress_suite` → `find_failure_envelope` → `suggest_design_changes` → `compare_revisions` (when two revisions exist) → `export_handoff` → `get_replay_url`. Call `export_handoff` with `format` (`ardupilot-params` | `gazebo-sdf` | `all`) and one of `cad`, `design`, or `analysis`; optional `outDir` writes the handoff files.

## Features

- STEP import through OpenCASCADE WASM (`occt-import-js`) plus pure-TS STL, OBJ, and GLB parsers
- Per-part volume, centroid, and 3×3 inertia, shifted to the assembly CG
- Layout detection for quadrotor, hexrotor, octorotor, quadplane VTOL, tailsitter VTOL, and fixed-wing
- Empty vs loaded CG and static pitch stability margin from CAD wing/tail geometry
- 3D prop-to-wing / prop-to-airframe / pusher-to-ground clearance, including rotated props
- Wing-in-hover crosswind gust drag and pitching/weathercock torque on winged VTOL layouts
- 3D control allocation, motor-out survivability, VTOL wing loading, and 240 Hz failure-envelope sweeps
- `compare` CLI and `compare_revisions` MCP tool for deterministic CAD revision diffs
- Headless CLI and MCP tools for Codex, Claude Code, Cursor, or any MCP/CLI agent
- `?mode=replay` viewer with a 5-second Design Digest banner; full v2.1 sandbox stays in the Manual Sandbox drawer

## Local development

```bash
npm ci
npm run dev
```

CLI / MCP:

```bash
npm run build:cli
npx control-playground analyze-cad fixtures/cad/quad-layout.step --spec fixtures/cad/quad-spec.json
npx control-playground compare fixtures/cad/quad-layout.step fixtures/cad/quad-layout.step --markdown
node dist/mcp-server.js
```

Other commands:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

GitHub Pages serves the browser app at `/control-playground/`. Local `npm run dev` and `npm run preview` stay at `/`. The Pages workflow sets `GITHUB_PAGES=true` so the production build emits `/control-playground/` asset URLs.

## OpenAI Codex

```bash
npm ci
npm run build:cli
codex --sandbox
# Then ask Codex to follow SKILL.md with your .step file.
```

`llms.txt` and `SKILL.md` are the handoff kit. Codex can also launch the MCP server:

```json
{
  "mcpServers": {
    "control-playground": {
      "command": "node",
      "args": ["dist/mcp-server.js"]
    }
  }
}
```

## Claude Code

```bash
npm ci
npm run build:cli
claude
```

Claude Code reads `CLAUDE.md` (which starts with `@AGENTS.md`) and `SKILL.md`. To register the MCP server:

```bash
claude mcp add control-playground -- node dist/mcp-server.js
```

## Architecture

| Path | Role |
| --- | --- |
| `src/cad/` | STEP/STL/OBJ/GLB import, mass properties, layout, stability, clearance |
| `src/analysis/` | Allocation, VTOL, hover gust aero, failure envelope, compare, verdict |
| `src/cli/` | Headless JSON CLI |
| `src/mcp/` | Stdio MCP server |
| `src/sim/` | Plant, actuators, sensors, faults, lockstep runner, presets |
| `src/control/` | PID, mixer, DARE LQR/LQI, MPC |
| `src/advisor/` | Stress Suite, diagnosis, suggested fixes |
| `src/render/` | Arena canvas and telemetry plots |
| `src/ui/` | Controls and URL serialization |
| `tests/` | Vitest coverage |
| `fixtures/cad/` | Minimal STEP cubes and named assemblies |

## License

MIT © 2026 Austin Gmuer
