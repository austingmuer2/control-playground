# STATUS

## Current stage

v2.1 Cockpit UX and Design-Advisor in progress on `cursor/v2-prototyping-bench-arena-d1be` (PR #2), targeting `cursor/v1-quadrotor-pid-sandbox-b765`.

## Repo

- URL: https://github.com/austingmuer2/control-playground
- Live URL: TBD — awaiting explicit deploy approval
- v1 PR: https://github.com/austingmuer2/control-playground/pull/1

## v2.1 milestone checklist

- [x] Fixed desktop cockpit: pinned Arena, diagnosis strip, and plots; tabbed right dock
- [x] Official engineering labels with `?` tooltips
- [x] Live What's Happening diagnosis strip
- [x] Headless 4-test Stress Suite, classification, quantified fixes, Apply & Re-Test, Undo
- [x] typecheck, lint, test, build, and 1280×800 smoke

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

- `npm run typecheck`, `npm run lint`, `npm test` (39/39), and `npm run build` passed with zero errors.
- Headless 1280×800 smoke: Arena, diagnosis strip, and plots stay visible without page scroll; `?` tooltips render unclipped; Underpowered Rig Design Check shows 0/4 and quantified fixes; Apply & Re-Test improves the score to 4/4 and resets the live Arena. Console was clean.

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
