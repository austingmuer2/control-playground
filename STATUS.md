# STATUS

## Current stage

v2 PR ready for review on `cursor/v2-prototyping-bench-arena-d1be`, targeting `cursor/v1-quadrotor-pid-sandbox-b765` so `main` stays untouched until Austin merges PR #1.

## Repo

- URL: https://github.com/austingmuer2/control-playground
- Live URL: TBD — awaiting explicit deploy approval
- v1 PR: https://github.com/austingmuer2/control-playground/pull/1

## v2 milestone checklist

- [x] Live overshoot uses signed projection; per-axis X/Z metrics
- [x] Waypoint clicks preserve controller trim; episode Reset clears state
- [x] Attitude-priority saturation mixer
- [x] Parametric vehicle builder with presets and live sliders
- [x] Live design-chokepoint panel (TWR, tilt/accel, attitude authority, saturation, motor-loss)
- [x] Lockstep Arena: cascaded PID, LQR/LQI via DARE, constrained MPC
- [x] Overlay vehicles/trails, rolling plots, live comparison table
- [x] Fault injection: motor loss, ESC lag, battery sag, sensor lag/noise, GPS dropout
- [x] Challenge presets and shareable scenario URLs
- [x] `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` passing
- [x] Browser smoke of Arena + faults

## v1 milestone checklist

- [x] Project Repo Starter baseline
- [x] TypeScript + Vite + Canvas 2D + Vitest, zero runtime dependencies
- [x] Planar 2D quadrotor PID sandbox (PR #1)

## Verification

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` (34/34), and `npm run build` passed with zero errors.
- Headless browser smoke: Arena overlay with PID + LQR + MPC, vehicle presets, chokepoint Fail on the underpowered rig, fault injection, challenge presets, plots, comparison table, and Copy Scenario Link. Console was clean.

## Key technical decisions

- World frame is +x right, +z up; tilt θ is positive counter-clockwise.
- Physics remains classical RK4 at 240 Hz; MPC runs at 40 Hz with ZOH.
- LQR/LQI and MPC linearize about hover from the live `(m, L, I, g)` parameters.
- Faults and wind are applied identically to every active controller in lockstep.
- Sensor lag uses command-history replay; GPS dropout uses model dead-reckoning.
- URL query params serialize the active scenario; nothing is published without approval.

## Open blockers / next steps

- v2 PR review.
- Merge to `main` awaits Austin's explicit go-ahead.
- Public deploy awaits Austin's explicit go-ahead.
