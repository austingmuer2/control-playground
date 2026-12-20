# Control Playground

AI-first aircraft design-validation tool. Give an agent this repo and a 3D CAD file (`.step`, `.stp`, `.stl`, `.obj`, or `.glb`) to extract mass/CG/inertia, detect physical chokepoints, run headless stress tests and failure-envelope sweeps, get quantified design fixes, and open a visual replay link.

v3 keeps the v2.1 PID / LQR / MPC Arena and Design Advisor, and adds a STEP/mesh CAD analyzer, CLI, stdio MCP server, and a simplified replay viewer.

## Features

- STEP import through OpenCASCADE WASM (`occt-import-js`) plus pure-TS STL, OBJ, and GLB parsers
- Per-part volume, centroid, and 3×3 inertia, shifted to the assembly CG
- Layout detection for quadrotor, hexrotor, octorotor, quadplane VTOL, and tailsitter VTOL
- 3D control allocation, motor-out survivability, VTOL wing loading, and 240 Hz failure-envelope sweeps
- Headless CLI and MCP tools for Codex, Claude Code, Cursor, or any MCP/CLI agent
- `?mode=replay` viewer with a Verdict Banner; full v2.1 sandbox stays in the Manual Sandbox drawer

## Local development

```bash
npm ci
npm run dev
```

CLI / MCP:

```bash
npm run build:cli
npx control-playground analyze-cad fixtures/cad/quad-layout.step --spec fixtures/cad/quad-spec.json
node dist/mcp-server.js
```

Other commands:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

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
| `src/cad/` | STEP/STL/OBJ/GLB import, mass properties, layout detection |
| `src/analysis/` | Allocation, VTOL, failure envelope, verdict |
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
