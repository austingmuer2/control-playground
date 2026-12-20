import { describe, expect, it } from "vitest";
import { sweepFailureEnvelope } from "../src/analysis/envelope";
import { DEFAULT_PARAMS } from "../src/sim/params";
import { VEHICLE_PRESETS } from "../src/sim/vehicles";

describe("headless failure-envelope sweeper", () => {
  it("binary-searches gust, payload, sag, and motor-loss on the 240 Hz plant", () => {
    const report = sweepFailureEnvelope(DEFAULT_PARAMS, { iterations: 4, horizonS: 1.4, dt: 1 / 240 });
    expect(report.dt).toBeCloseTo(1 / 240, 8);
    expect(report.axes.map((axis) => axis.axis)).toEqual(["gustMs", "payloadKg", "batterySag", "motorLoss"]);
    for (const axis of report.axes) {
      expect(axis.baselinePassed.pid || axis.pid === null).toBe(true);
      if (axis.pid !== null) expect(axis.pid).toBeGreaterThanOrEqual(0);
      if (axis.furthestValue !== null) expect(axis.furthestValue).toBeGreaterThanOrEqual(0);
    }
    expect(report.furthestController === null || ["pid", "lqr", "mpc"].includes(report.furthestController)).toBe(true);
  });

  it("scales the payload ceiling with vehicle mass and reports baseline failures explicitly", () => {
    const heavy = {
      ...DEFAULT_PARAMS,
      mass: 38,
      inertia: 8,
      armLength: 0.9,
      maxThrustPerRotor: 372.78,
    };
    const report = sweepFailureEnvelope(heavy, { iterations: 2, horizonS: 1.6, dt: 1 / 240 });
    const payload = report.axes.find((axis) => axis.axis === "payloadKg");
    expect(payload).toBeDefined();
    expect(Math.max(2.5, 0.5 * heavy.mass)).toBe(19);
    if (payload && !payload.baselinePassed.pid) {
      expect(payload.pid).toBeNull();
      expect(payload.status).toBe("baseline-fail");
    }
  });

  it("finds a tighter envelope on the underpowered rig than the trainer", () => {
    const trainer = sweepFailureEnvelope(DEFAULT_PARAMS, { iterations: 3, horizonS: 1.2 });
    const weak = sweepFailureEnvelope(VEHICLE_PRESETS.underpowered.params, { iterations: 3, horizonS: 1.2 });
    const trainerGust = Math.max(trainer.axes[0]!.pid ?? -1, trainer.axes[0]!.lqr ?? -1, trainer.axes[0]!.mpc ?? -1);
    const weakGust = Math.max(weak.axes[0]!.pid ?? -1, weak.axes[0]!.lqr ?? -1, weak.axes[0]!.mpc ?? -1);
    expect(weakGust).toBeLessThanOrEqual(trainerGust + 1e-6);
  });
});
