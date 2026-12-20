import { describe, expect, it } from "vitest";
import { closedLoop, solveDare } from "../src/control/dare";
import { LqiController, lqrClosedLoopStable } from "../src/control/lqr";
import { hoverDiscrete } from "../src/control/linearize";
import { spectralRadiusPower } from "../src/math/linalg";
import { DEFAULT_PARAMS } from "../src/sim/params";
import { VEHICLE_PRESETS } from "../src/sim/vehicles";

describe("DARE LQR / LQI", () => {
  it("solves the discrete double-integrator Riccati equation", () => {
    const A = [
      [1, 0.1],
      [0, 1],
    ];
    const B = [[0.005], [0.1]];
    const Q = [
      [1, 0],
      [0, 1],
    ];
    const R = [[0.1]];
    const result = solveDare(A, B, Q, R);
    expect(result.converged).toBe(true);
    expect(result.P[0]![0]!).toBeGreaterThan(0);
    const rho = spectralRadiusPower(closedLoop(A, B, result.K));
    expect(rho).toBeLessThan(1);
  });

  it("produces a finite stabilizing LQI gain on the trainer plant", () => {
    expect(lqrClosedLoopStable(DEFAULT_PARAMS)).toBe(true);
    const model = hoverDiscrete(DEFAULT_PARAMS, 1 / 240);
    const Q = [
      [4, 0, 0, 0, 0, 0],
      [0, 4, 0, 0, 0, 0],
      [0, 0, 8, 0, 0, 0],
      [0, 0, 0, 1, 0, 0],
      [0, 0, 0, 0, 1, 0],
      [0, 0, 0, 0, 0, 1],
    ];
    const R = [
      [0.2, 0],
      [0, 0.4],
    ];
    const dare = solveDare(model.Ad, model.Bd, Q, R);
    expect(dare.converged).toBe(true);
    expect(spectralRadiusPower(closedLoop(model.Ad, model.Bd, dare.K), 250)).toBeLessThan(1);
  });

  it("redesigns when vehicle parameters change", () => {
    const ctrl = new LqiController(DEFAULT_PARAMS);
    const k0 = ctrl.getGain()[0]![1]!;
    ctrl.setVehicleParams(VEHICLE_PRESETS.cargo.params);
    const k1 = ctrl.getGain()[0]![1]!;
    expect(Math.abs(k0 - k1)).toBeGreaterThan(1e-3);
  });
});
