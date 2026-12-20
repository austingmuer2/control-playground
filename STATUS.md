# STATUS

## Current stage

v1 PR ready for review: https://github.com/austingmuer2/control-playground/pull/1

## Repo

- URL: https://github.com/austingmuer2/control-playground
- Live URL: TBD — awaiting explicit deploy approval

## v1 milestone checklist

- [x] Project Repo Starter baseline (`AGENTS.md`, `CLAUDE.md`, `STATUS.md`, `LICENSE`, `README.md`, CI)
- [x] TypeScript + Vite + Canvas 2D + Vitest, zero runtime dependencies
- [x] Planar 2D quadrotor plant with RK4 at 240 Hz and 60 fps accumulator
- [x] Cascaded PID with tilt clamp, gravity feedforward, anti-windup, filtered derivative
- [x] Step-response metrics (overshoot, settling time, SSE, rise time, peak tilt)
- [x] Arena renderer, trajectory trail, rotor plumes, wind indicator, rolling plots
- [x] Dark-mode UI: click-to-waypoint, gain sliders, gust trigger, pause/reset/speed
- [x] Unit tests: hover equilibrium, PID convergence, analytic metrics, determinism
- [x] `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` passing

## Verification

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` passed with zero errors or warnings.
- Browser check: click-to-waypoint, wind gust, pause/resume, reset, gain sliders, desktop and mobile layouts, and a clean console.

## Key technical decisions

- World frame is +x right, +z up; tilt θ is positive counter-clockwise.
- Generic textbook plant: 0.5 kg mass, 0.17 m arm, 0.0023 kg·m² inertia, 7.5 N/rotor max thrust.
- Physics uses classical RK4 with zero-order-hold thrusts at a fixed 240 Hz step.
- Horizontal outer loop commands desired tilt; vertical loop adds gravity feedforward and `1/cos θ` tilt compensation.
- PID uses integrator clamping plus back-calculation anti-windup and a first-order filtered derivative.
- Metrics reset on every new waypoint and score Euclidean progress toward that target.

## Open blockers / next steps

- Merge to `main` awaits Austin's explicit go-ahead.
- Public deploy awaits Austin's explicit go-ahead.
- After v1: LQR/MPC loops and a fault-injection Arena.
