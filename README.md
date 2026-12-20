# Control Playground

Zero-install 60 fps browser lab for a planar 2D quadrotor. v2 is an early-stage aircraft and fault prototyping bench plus a deterministic controller Arena: cascaded PID, LQR/LQI, and constrained MPC fly the same vehicle, waypoints, wind, and faults side by side.

## Features

- Parametric vehicle builder with presets (`Agile 5" Quad`, `Balanced Trainer`, `Heavy-Lift Cargo`, `Underpowered Payload Rig`) and live mass / arm / inertia / thrust / motor-lag sliders
- Live design-chokepoint panel: hover TWR, tilt and lateral-accel authority, attitude authority, saturation headroom, motor-loss margin
- Lockstep Arena with color-coded overlay vehicles, trails, plots, and a comparison table
- Fault injection: motor degradation, ESC lag, battery sag, sensor lag/noise, GPS dropout
- Challenge presets and a Copy Scenario Link button
- Click-to-waypoint arena; waypoint changes keep controller trim

## Local development

```bash
npm ci
npm run dev
```

Other commands:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Architecture

| Path | Role |
| --- | --- |
| `src/sim/` | Plant, actuators, sensors, faults, lockstep runner, presets |
| `src/control/` | PID, mixer, DARE LQR/LQI, MPC |
| `src/analysis/` | Chokepoint diagnostics |
| `src/metrics/` | Live signed-projection and per-axis metrics |
| `src/render/` | Arena canvas and telemetry plots |
| `src/ui/` | Controls and URL serialization |
| `tests/` | Vitest coverage |

The stack is TypeScript, Vite, HTML5 Canvas 2D, and Vitest, with no runtime dependencies.

## License

MIT © 2026 Austin Gmuer
