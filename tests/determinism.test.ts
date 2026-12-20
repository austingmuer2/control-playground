import { describe, expect, it } from "vitest";
import { Simulation } from "../src/sim/simulation";

function runScenario(): ReturnType<Simulation["snapshot"]> {
  const sim = new Simulation();
  sim.setTarget(1.1, 3.1);
  const gustStep = Math.round(0.75 / sim.dt);
  const steps = Math.round(3 / sim.dt);

  for (let i = 0; i < steps; i += 1) {
    if (i === gustStep) {
      sim.triggerGust(2.8, 0.3);
    }
    if (i === Math.round(1.6 / sim.dt)) {
      sim.setTarget(-0.6, 2.7);
    }
    sim.step();
  }

  return sim.snapshot();
}

describe("determinism", () => {
  it("produces bit-identical results for identical initial state and inputs", () => {
    const a = runScenario();
    const b = runScenario();

    expect(a.time).toBe(b.time);
    expect(a.state.x).toBe(b.state.x);
    expect(a.state.z).toBe(b.state.z);
    expect(a.state.theta).toBe(b.state.theta);
    expect(a.state.vx).toBe(b.state.vx);
    expect(a.state.vz).toBe(b.state.vz);
    expect(a.state.omega).toBe(b.state.omega);
    expect(a.control.thrusts.left).toBe(b.control.thrusts.left);
    expect(a.control.thrusts.right).toBe(b.control.thrusts.right);
    expect(a.wind.fx).toBe(b.wind.fx);
    expect(a.wind.fz).toBe(b.wind.fz);
    expect(a.target.x).toBe(b.target.x);
    expect(a.target.z).toBe(b.target.z);
  });
});
