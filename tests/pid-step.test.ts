import { describe, expect, it } from "vitest";
import { Simulation } from "../src/sim/simulation";

describe("cascaded PID step response", () => {
  it("converges stably to a new waypoint", () => {
    const sim = new Simulation();
    sim.setTarget(1.4, 3.4);

    const horizon = 8;
    const steps = Math.round(horizon / sim.dt);
    let maxAbsTilt = 0;
    let maxAbsX = 0;

    for (let i = 0; i < steps; i += 1) {
      sim.step();
      const state = sim.getState();
      maxAbsTilt = Math.max(maxAbsTilt, Math.abs(state.theta));
      maxAbsX = Math.max(maxAbsX, Math.abs(state.x));
      expect(Number.isFinite(state.x)).toBe(true);
      expect(Number.isFinite(state.z)).toBe(true);
      expect(Number.isFinite(state.theta)).toBe(true);
    }

    const state = sim.getState();
    expect(Math.abs(state.x - 1.4)).toBeLessThan(0.06);
    expect(Math.abs(state.z - 3.4)).toBeLessThan(0.06);
    expect(Math.abs(state.vx)).toBeLessThan(0.08);
    expect(Math.abs(state.vz)).toBeLessThan(0.08);
    expect(Math.abs(state.theta)).toBeLessThan((4 * Math.PI) / 180);
    expect(maxAbsTilt).toBeLessThan((25 * Math.PI) / 180 + 1e-6);
    expect(maxAbsX).toBeLessThan(2.2);
  });
});
