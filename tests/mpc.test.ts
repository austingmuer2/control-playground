import { describe, expect, it } from "vitest";
import { MpcController } from "../src/control/mpc";
import { DEFAULT_PARAMS } from "../src/sim/params";
import { hoverState } from "../src/sim/quadrotor";
import { LockstepArena } from "../src/sim/lockstep";

describe("constrained MPC", () => {
  it("respects tilt and thrust bounds on the first predicted horizon", () => {
    const mpc = new MpcController(DEFAULT_PARAMS);
    const state = hoverState(0, 2.5);
    const out = mpc.update(state, { x: 2.2, z: 3.4 }, 1 / 240);
    expect(out.thrustDes).toBeGreaterThanOrEqual(0);
    expect(out.thrustDes).toBeLessThanOrEqual(2 * DEFAULT_PARAMS.maxThrustPerRotor + 1e-6);
    expect(Math.abs(out.torque)).toBeLessThanOrEqual(
      DEFAULT_PARAMS.armLength * DEFAULT_PARAMS.maxThrustPerRotor + 1e-6,
    );
    const plan = new Array(24).fill(0);
    const tilts = mpc.predictTilt(state, plan);
    expect(tilts.every((th) => Math.abs(th) <= DEFAULT_PARAMS.maxTilt + 0.05)).toBe(true);
  });

  it("drives the plant toward a waypoint without diverging", () => {
    const arena = new LockstepArena({ controllers: ["mpc"] });
    arena.setTarget(1.2, 3.2);
    for (let i = 0; i < Math.round(8 / arena.dt); i += 1) {
      arena.step();
    }
    const agent = arena.snapshot().agents[0]!;
    expect(agent.diverged).toBe(false);
    expect(agent.crashed).toBe(false);
    expect(Math.abs(agent.state.x - 1.2)).toBeLessThan(0.12);
    expect(Math.abs(agent.state.z - 3.2)).toBeLessThan(0.12);
  });
});
