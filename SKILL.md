# Control Playground v3 — AI agent skill

Use this skill when a user hands you this repository plus a 3D aircraft CAD file and wants mass properties, physical chokepoints, stress tests, design fixes, and a visual replay link.

## When to use

- The user provides `.step`, `.stp`, `.stl`, `.obj`, or `.glb`
- The aircraft is a quad, hex, octo, quadplane VTOL, or tailsitter VTOL
- You need a machine-readable verdict rather than a manual slider session

If the file is Autodesk Inventor `.ipt`, stop and tell the user to export STEP: **File → Export → CAD Format → STEP**.

## Setup

```bash
npm ci
npm run build:cli
```

Optional MCP server:

```bash
node dist/mcp-server.js
```

## End-to-end workflow

1. Confirm the CAD path and ask for a mass/propulsion spec if the STEP file has no weights.
2. Analyze geometry:

```bash
npx control-playground analyze-cad path/to/airframe.step --spec spec.json
```

3. Read `layout`, `assembly.massKg`, `assembly.centroid`, `assembly.inertiaCg`, `rotors`, and `warnings`. If `assembly.uniformDensity` is true, say so. `unitsDetected` is the source CAD unit; all geometry and inertia outputs are SI metres / kg·m². Do not pass `--units m` on STEP files — OCCT already emits millimetres.
4. Run the stress suite and failure envelope:

```bash
npx control-playground stress-suite --cad path/to/airframe.step --spec spec.json
npx control-playground failure-envelope --cad path/to/airframe.step --spec spec.json
```

5. Get ranked chokepoints and quantified fixes:

```bash
npx control-playground suggest-changes --cad path/to/airframe.step --spec spec.json
```

6. Generate the replay link and give it to the user:

```bash
npx control-playground replay-url --cad path/to/airframe.step --spec spec.json --base-url http://localhost:5173/
```

7. Start the viewer with `npm run dev` if it is not already running. The replay URL opens `?mode=replay` with the Verdict Banner, Flight Arena, and compact plots. Manual sliders stay inside **Manual Sandbox**.

## Spec file

```json
{
  "totalMassKg": 1.8,
  "partMasses": { "battery": 0.42, "payload": 0.25 },
  "maxThrustPerMotorN": 9.5,
  "propDiameterM": 0.254,
  "escTauS": 0.035,
  "pusherMaxThrustN": 16,
  "wingCLMax": 1.25
}
```

Name the CAD solids `motor1`, `prop1`, `wing`, `pusher`, `tail`, `battery`, `body`, and similar so layout detection can see the configuration.

## MCP tools

- `analyze_airframe`
- `run_stress_suite`
- `find_failure_envelope`
- `suggest_design_changes`
- `get_replay_url`

## Output contract

Return the JSON verdict (`pass` | `warn` | `fail`), the top chokepoints, the quantified design changes, and the replay URL. Do not invent mass numbers that were not in the spec or CAD report.
