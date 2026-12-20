import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS, hoverThrustPerRotor, PHYSICS_DT } from "../src/sim/params";
import { accelerations, hoverState, rk4Step } from "../src/sim/quadrotor";
import { Simulation } from "../src/sim/simulation";

describe("hover equilibrium", () => {
  it("has zero vertical and angular acceleration at equilibrium thrust", () => {
    const state = hoverState(0, 2.5);
    const hover = hoverThrustPerRotor();
    const accel = accelerations(state, { left: hover, right: hover }, DEFAULT_PARAMS);

    expect(accel.ax).toBeCloseTo(0, 12);
    expect(accel.az).toBeCloseTo(0, 12);
    expect(accel.alpha).toBeCloseTo(0, 12);
  });

  it("stays stationary under open-loop hover thrust", () => {
    let state = hoverState(-0.4, 2.2);
    const hover = hoverThrustPerRotor();
    const thrusts = { left: hover, right: hover };

    for (let i = 0; i < 240; i += 1) {
      state = rk4Step(state, thrusts, DEFAULT_PARAMS, PHYSICS_DT);
    }

    expect(state.x).toBeCloseTo(-0.4, 10);
    expect(state.z).toBeCloseTo(2.2, 10);
    expect(state.theta).toBeCloseTo(0, 12);
    expect(state.vx).toBeCloseTo(0, 12);
    expect(state.vz).toBeCloseTo(0, 12);
    expect(state.omega).toBeCloseTo(0, 12);
  });

  it("holds hover with the cascaded controller", () => {
    const sim = new Simulation();
    for (let i = 0; i < 240; i += 1) {
      sim.step();
    }
    const state = sim.getState();
    expect(Math.abs(state.x)).toBeLessThan(1e-4);
    expect(Math.abs(state.z - 2.5)).toBeLessThan(1e-3);
    expect(Math.abs(state.theta)).toBeLessThan(1e-4);
  });
});
