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
      expect(axis.pid).toBeGreaterThanOrEqual(0);
      expect(axis.furthestValue).toBeGreaterThanOrEqual(0);
    }
    expect(["pid", "lqr", "mpc"]).toContain(report.furthestController);
  });

  it("finds a tighter envelope on the underpowered rig than the trainer", () => {
    const trainer = sweepFailureEnvelope(DEFAULT_PARAMS, { iterations: 3, horizonS: 1.2 });
    const weak = sweepFailureEnvelope(VEHICLE_PRESETS.underpowered.params, { iterations: 3, horizonS: 1.2 });
    const trainerGust = Math.max(trainer.axes[0]!.pid, trainer.axes[0]!.lqr, trainer.axes[0]!.mpc);
    const weakGust = Math.max(weak.axes[0]!.pid, weak.axes[0]!.lqr, weak.axes[0]!.mpc);
    expect(weakGust).toBeLessThanOrEqual(trainerGust + 1e-6);
  });
});
