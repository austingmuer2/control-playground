import { describe, expect, it } from "vitest";
import { computeChokepoints, hoverTwr } from "../src/analysis/chokepoints";
import { DEFAULT_FAULTS } from "../src/sim/faults";
import { DEFAULT_PARAMS } from "../src/sim/params";
import { VEHICLE_PRESETS } from "../src/sim/vehicles";

describe("design chokepoints", () => {
  it("passes the balanced trainer and fails the underpowered rig", () => {
    expect(hoverTwr(DEFAULT_PARAMS)).toBeGreaterThan(1.6);
    const trainer = computeChokepoints(DEFAULT_PARAMS, DEFAULT_FAULTS, {
      saturatedFraction: 0,
      headroom: 0.6,
    });
    expect(trainer.checks.find((c) => c.id === "twr")?.status).toBe("pass");

    const weak = computeChokepoints(VEHICLE_PRESETS.underpowered.params, DEFAULT_FAULTS, {
      saturatedFraction: 0.4,
      headroom: 0.02,
    });
    expect(weak.hoverTwr).toBeLessThan(1.2);
    expect(weak.checks.find((c) => c.id === "twr")?.status).toBe("fail");
  });

  it("flags motor-loss margin when remaining thrust cannot hover", () => {
    const report = computeChokepoints(
      VEHICLE_PRESETS.underpowered.params,
      { ...DEFAULT_FAULTS, motorSide: "right", motorLoss: 0.8 },
      { saturatedFraction: 0.5, headroom: 0 },
    );
    expect(report.checks.find((c) => c.id === "motor")?.status).not.toBe("pass");
  });
});
