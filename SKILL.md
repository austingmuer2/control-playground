# Control Playground v4 — AI agent skill

Use this skill when a user hands you this repository plus a 3D aircraft CAD file and wants mass properties, physical chokepoints, CAD geometry sanity checks, stress tests, design fixes, revision diffs, and a visual replay link.

## When to use

- The user provides `.step`, `.stp`, `.stl`, `.obj`, or `.glb`
- The aircraft is a quad, hex, octo, quadplane VTOL, tailsitter VTOL, or fixed-wing
- You need a machine-readable verdict rather than a manual slider session
- You need to compare two CAD revisions without eyeballing screenshots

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

3. Read `layout`, `assembly.massKg`, `assembly.centroid`, `assembly.inertiaCg`, `rotors`, `stability`, `clearance`, and `warnings`. If `assembly.uniformDensity` is true, say so. `unitsDetected` is the source CAD unit; all geometry and inertia outputs are SI metres / kg·m². Do not pass `--units m` on STEP files — OCCT already emits millimetres.
4. For winged layouts, read loaded vs empty static pitch margin (`loadedStaticMarginPct`, `emptyStaticMarginPct`, `neutralPointMacPct`). Empty CG excludes payload parts matching `payload|cargo|gimbal|camera|sensor` or `spec.payloadPartNames`. Fail if either margin is `<= 0% MAC`; warn if `< 5%` or `> 35%`.
5. Read prop-to-airframe and pusher ground clearance. Fail if prop clearance `<= 0 m` or pusher ground clearance `< 0.05 m`.
6. Run the stress suite and failure envelope. Winged VTOL hover gusts include wing/tail drag and pitching/weathercock torque:

```bash
npx control-playground stress-suite --cad path/to/airframe.step --spec spec.json
npx control-playground failure-envelope --cad path/to/airframe.step --spec spec.json
```

7. Get ranked chokepoints and quantified fixes, including CG shift `Δx` in cm and battery/payload bay-swap results when that swap restores margin:

```bash
npx control-playground suggest-changes --cad path/to/airframe.step --spec spec.json
```

8. Compare two CAD revisions:

```bash
npx control-playground compare rev-a.step rev-b.step --spec-a specA.json --spec-b specB.json --markdown
```

9. Generate the replay link and give it to the user:

```bash
npx control-playground replay-url --cad path/to/airframe.step --spec spec.json --base-url http://localhost:5173/
```

10. Start the viewer with `npm run dev` if it is not already running. The replay URL opens `?mode=replay` with the Design Digest banner, Flight Arena, and compact plots. Manual sliders stay inside **Manual Sandbox**.

## Spec file

```json
{
  "totalMassKg": 1.8,
  "partMasses": { "battery": 0.42, "payload": 0.25 },
  "payloadPartNames": ["payload", "gimbal"],
  "maxThrustPerMotorN": 9.5,
  "propDiameterM": 0.254,
  "escTauS": 0.035,
  "pusherMaxThrustN": 16,
  "wingCLMax": 1.25
}
```

Name the CAD solids `motor1`, `prop1`, `wing`, `pusher`, `tail`, `battery`, `payload`, `body`, and similar so layout, empty-CG, and clearance checks can see the configuration.

## MCP tools

- `analyze_airframe` — call first with a CAD path; returns mass/CG/inertia, layout, margin, clearance
- `run_stress_suite` — call after analyze; returns the 4-test PID/LQR/MPC Design Check
- `find_failure_envelope` — call for gust/payload/sag/motor-loss ceilings
- `suggest_design_changes` — call for the pass/warn/fail verdict and quantified fixes
- `compare_revisions` — call when two CAD revisions exist; returns a deterministic diff
- `export_handoff` — call after a validated verdict; returns ArduPilot/Gazebo SITL handoff files or a validation failure
- `get_replay_url` — call last; returns the `?mode=replay` Design Digest link

## Output contract

Return the JSON verdict (`pass` | `warn` | `fail`), the top chokepoints (including static margin and prop clearance), the quantified design changes, and the replay URL. For revision reviews, return the `compare` table plus `improved[]` / `regressed[]` / `unchanged[]`. Do not invent mass numbers that were not in the spec or CAD report. Do not skip empty-CG, prop clearance, or wing-in-hover gust checks on winged VTOL layouts.
