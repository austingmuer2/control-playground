# AGENTS.md

## Purpose & scope

Control Playground is a Live Control-Loop & Fault Playground: a browser lab for watching feedback controllers fly a vehicle, starting with a v1 2D quadrotor PID sandbox and growing toward PID/LQR/MPC plus a fault-injection Arena.

Out of scope: private flight code, auto-merging, and unapproved public deploys.

## Repo layout

- `src/sim/` — planar 2D quadrotor plant, RK4 integrator, wind gust model, simulation clock
- `src/control/` — cascaded PID (position → altitude → attitude) with anti-windup
- `src/metrics/` — step-response metrics tracker
- `src/render/` — Canvas 2D arena and rolling telemetry plots
- `src/ui/` — dark-mode engineering controls
- `src/main.ts` — app bootstrap
- `tests/` — Vitest unit tests for plant, controller, metrics, and determinism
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
