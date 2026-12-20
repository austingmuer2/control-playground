import { describe, expect, it } from "vitest";
import { allocateAttitudePriority, allocateProportionalScale } from "../src/control/allocation";
import { DEFAULT_PARAMS } from "../src/sim/params";

describe("attitude-priority allocation", () => {
  it("preserves differential torque when one rotor saturates", () => {
    const thrustDes = 14.2;
    const torqueDes = 0.9;
    const mixed = allocateAttitudePriority(thrustDes, torqueDes, DEFAULT_PARAMS);
    const torque = DEFAULT_PARAMS.armLength * (mixed.thrusts.right - mixed.thrusts.left);
    expect(torque).toBeCloseTo(torqueDes, 6);
    expect(mixed.thrusts.left).toBeGreaterThanOrEqual(DEFAULT_PARAMS.minThrustPerRotor);
    expect(mixed.thrusts.right).toBeLessThanOrEqual(DEFAULT_PARAMS.maxThrustPerRotor + 1e-9);
    expect(mixed.collectiveTrimmed).toBe(true);
  });

  it("does not scale torque away the way the v1 proportional mixer did", () => {
    const thrustDes = 14.4;
    const torqueDes = 1.0;
    const priority = allocateAttitudePriority(thrustDes, torqueDes, DEFAULT_PARAMS);
    const legacy = allocateProportionalScale(thrustDes, torqueDes, DEFAULT_PARAMS);
    const tauPriority = DEFAULT_PARAMS.armLength * (priority.thrusts.right - priority.thrusts.left);
    const tauLegacy = DEFAULT_PARAMS.armLength * (legacy.right - legacy.left);
    expect(Math.abs(tauPriority - torqueDes)).toBeLessThan(Math.abs(tauLegacy - torqueDes) + 1e-9);
    expect(tauPriority).toBeCloseTo(torqueDes, 5);
  });

  it("matches the unsaturated inverse mixer", () => {
    const mixed = allocateAttitudePriority(6, 0.2, DEFAULT_PARAMS);
    expect(mixed.thrusts.left + mixed.thrusts.right).toBeCloseTo(6, 8);
    expect(DEFAULT_PARAMS.armLength * (mixed.thrusts.right - mixed.thrusts.left)).toBeCloseTo(0.2, 8);
  });
});
