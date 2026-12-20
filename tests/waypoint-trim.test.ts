import { describe, expect, it } from "vitest";
import { LockstepArena } from "../src/sim/lockstep";
import { Simulation } from "../src/sim/simulation";

describe("waypoint click preserves wind trim", () => {
  it("does not zero PID integrators on a new Simulation target", () => {
    const sim = new Simulation();
    sim.triggerGust(0, 0);
    // Drive a persistent bias by holding a target offset long enough to integrate.
    sim.setTarget(0.8, 2.5);
    for (let i = 0; i < 360; i += 1) {
      sim.step();
    }
    const before = sim.getController().getIntegrators();
    sim.setTarget(-0.4, 2.7);
    const after = sim.getController().getIntegrators();
    expect(Math.abs(before.x) + Math.abs(before.z) + Math.abs(before.theta)).toBeGreaterThan(1e-4);
    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.z).toBeCloseTo(before.z, 10);
    expect(after.theta).toBeCloseTo(before.theta, 10);
  });

  it("clears integrators only on a full episode reset", () => {
    const sim = new Simulation();
    sim.setTarget(1.0, 3.0);
    for (let i = 0; i < 240; i += 1) sim.step();
    sim.reset(false);
    const integ = sim.getController().getIntegrators();
    expect(integ.x).toBe(0);
    expect(integ.z).toBe(0);
    expect(integ.theta).toBe(0);
  });

  it("keeps lockstep PID trim across waypoint clicks", () => {
    const arena = new LockstepArena({ controllers: ["pid"] });
    arena.setSteadyWind(1.2, 0);
    arena.setTarget(0.5, 2.5);
    for (let i = 0; i < 480; i += 1) arena.step();
    const before = arena.getPidIntegrators();
    arena.setTarget(-0.7, 2.8);
    const after = arena.getPidIntegrators();
    expect(before).not.toBeNull();
    expect(after?.x).toBeCloseTo(before!.x, 10);
    expect(after?.z).toBeCloseTo(before!.z, 10);
  });
});
