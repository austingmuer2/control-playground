# AGENTS.md

## Purpose & scope

Control Playground is a Live Control-Loop & Fault Playground: a browser lab for watching feedback controllers fly a vehicle. v2 adds a parametric aircraft builder, live design-chokepoint diagnostics, a deterministic PID / LQR / MPC Arena, fault injection, challenge presets, and shareable scenario URLs.

Out of scope: private flight code, auto-merging, and unapproved public deploys.

## Repo layout

- `src/sim/` — planar plant, RK4, wind, actuators, sensors, faults, lockstep Arena runner, vehicle/scenario presets
- `src/control/` — cascaded PID, attitude-priority mixer, DARE LQR/LQI, constrained MPC, QP solver
- `src/analysis/` — live design-chokepoint diagnostics
- `src/advisor/` — headless Stress Suite, diagnosis, and suggested fixes
- `src/metrics/` — signed-projection and per-axis step-response tracker
- `src/math/` — dense linear algebra and seeded PRNG
- `src/render/` — Canvas 2D arena overlays and rolling plots
- `src/ui/` — controls, formatting, URL config serialization
- `src/main.ts` — app bootstrap
- `tests/` — Vitest unit tests
- `index.html` — browser entry
- `.github/workflows/ci.yml` — typecheck, lint, test, and build

## Commands

```bash
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
```

## Permanent workflow rules

- Always work on a feature branch and open a PR.
- Never merge to `main`, push directly to `main`, or publish/deploy publicly without the owner's explicit go-ahead.
- Never pull in private or partner code from other repos.
- Keep `STATUS.md` updated at the end of every milestone or PR.
