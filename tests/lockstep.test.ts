import { describe, expect, it } from "vitest";
import { LockstepArena } from "../src/sim/lockstep";

function run(): ReturnType<LockstepArena["snapshot"]> {
  const arena = new LockstepArena({ controllers: ["pid", "lqr", "mpc"], seed: 11 });
  arena.setTarget(1.1, 3.0);
  const gust = Math.round(0.6 / arena.dt);
  for (let i = 0; i < Math.round(2.4 / arena.dt); i += 1) {
    if (i === gust) arena.triggerGust(2.2, 0.2);
    arena.step();
  }
  return arena.snapshot();
}

describe("lockstep determinism", () => {
  it("replays PID, LQR, and MPC bit-identically", () => {
    const a = run();
    const b = run();
    expect(a.time).toBe(b.time);
    expect(a.agents).toHaveLength(3);
    for (let i = 0; i < 3; i += 1) {
      expect(a.agents[i]!.state.x).toBe(b.agents[i]!.state.x);
      expect(a.agents[i]!.state.z).toBe(b.agents[i]!.state.z);
      expect(a.agents[i]!.state.theta).toBe(b.agents[i]!.state.theta);
      expect(a.agents[i]!.control.thrusts.left).toBe(b.agents[i]!.control.thrusts.left);
    }
  });

  it("keeps every controller finite on a shared waypoint step", () => {
    const snap = run();
    for (const agent of snap.agents) {
      expect(Number.isFinite(agent.state.x)).toBe(true);
      expect(agent.diverged).toBe(false);
    }
  });
});
