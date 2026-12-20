# Control Playground

Zero-install 60 fps browser sandbox for a planar 2D quadrotor under cascaded PID control. Click the arena to send a waypoint, retune gains live, and inject decaying wind gusts while watching step-response metrics.

This is v1 of a Live Control-Loop & Fault Playground. Later milestones add LQR/MPC and a fault-injection Arena.

## Features

- Textbook 2D quadrotor plant (RK4, 240 Hz) with drag, rotor saturation, and wind
- Cascaded PID: horizontal position → tilt, altitude → collective thrust, attitude → differential torque
- Click-to-waypoint arena with trajectory trail, thrust-scaled rotor plumes, and gust indicator
- Live rolling plots for position, tilt, and rotor thrusts
- Step-response readout: overshoot, settling time, steady-state error, rise time, peak tilt
- Pause / reset / 0.5×–2× speed, gain sliders, and a manual wind-gust trigger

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

Headless simulation and math stay separate from rendering and DOM UI:

| Path | Role |
| --- | --- |
| `src/sim/` | Plant, RK4 integrator, wind model, simulation clock |
| `src/control/` | Cascaded PID and default gains |
| `src/metrics/` | Step-response tracker |
| `src/render/` | Arena canvas and telemetry plots |
| `src/ui/` | Controls and metric formatting |
| `src/main.ts` | Bootstrap and 60 fps loop |
| `tests/` | Vitest coverage for hover, tracking, metrics, determinism |

The stack is TypeScript, Vite, HTML5 Canvas 2D, and Vitest, with no runtime dependencies.

## License

MIT © 2026 Austin Gmuer
