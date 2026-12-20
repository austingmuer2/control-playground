import { describe, expect, it } from "vitest";
import { autoScalePid, runDesignCheck } from "../src/advisor";
import { classifyDesign } from "../src/advisor/classify";
import { DEFAULT_GAINS } from "../src/control/gains";
import { DEFAULT_LQR_WEIGHTS } from "../src/control/lqr";
import { DEFAULT_MPC_WEIGHTS } from "../src/control/mpc";
import { DEFAULT_FAULTS } from "../src/sim/faults";
import { DEFAULT_PARAMS } from "../src/sim/params";
import { VEHICLE_PRESETS } from "../src/sim/vehicles";

function inputFor(params = DEFAULT_PARAMS, gains = DEFAULT_GAINS) {
  return {
    params,
    gains,
    lqr: DEFAULT_LQR_WEIGHTS,
    mpc: DEFAULT_MPC_WEIGHTS,
    faults: DEFAULT_FAULTS,
  };
}

describe("design advisor", () => {
  it("runs the 4-test Stress Suite in under 1500 ms on the trainer", () => {
    const report = runDesignCheck(inputFor());
    expect(report.tests).toHaveLength(4);
    expect(report.tests.map((test) => test.id)).toEqual(["nominal", "gust", "sag", "motor"]);
    expect(report.elapsedMs).toBeLessThan(1500);
    expect(report.classification).toBe("Healthy Design");
    expect(report.passingTests).toBe(4);
  });

  it("classifies the Underpowered Payload Rig as a Hardware Choke Point", () => {
    const report = runDesignCheck(inputFor(VEHICLE_PRESETS.underpowered.params));
    expect(report.classification).toBe("Hardware Choke Point");
    expect(report.passingTests).toBe(0);
    expect(report.fixes.some((fix) => fix.id === "raise-thrust")).toBe(true);
  });

  it("turns a failing Underpowered Rig into a passing rig when the suggested fix is applied", () => {
    const before = runDesignCheck(inputFor(VEHICLE_PRESETS.underpowered.params));
    const fix = before.fixes.find((item) => item.id === "raise-thrust");
    expect(fix).toBeDefined();
    const params = { ...VEHICLE_PRESETS.underpowered.params, ...fix!.apply.params };
    const gains = fix!.apply.autoScalePid ? autoScalePid(params) : DEFAULT_GAINS;
    const after = runDesignCheck(inputFor(params, gains));
    expect(before.passingTests).toBe(0);
    expect(after.passingTests).toBe(4);
    expect(after.classification).toBe("Healthy Design");
  });

  it("auto-scales PID from mass, inertia, arm length, and gravity", () => {
    const cargo = autoScalePid(VEHICLE_PRESETS.cargo.params);
    expect(cargo.z.kp).toBeGreaterThan(DEFAULT_GAINS.z.kp);
    expect(cargo.theta.kp).toBeGreaterThan(DEFAULT_GAINS.theta.kp);
    const trainer = autoScalePid(DEFAULT_PARAMS);
    expect(trainer.z.kp).toBeCloseTo(DEFAULT_GAINS.z.kp, 6);
    expect(trainer.theta.kp).toBeCloseTo(DEFAULT_GAINS.theta.kp, 6);
  });

  it("recommends a thrust increase, never a cut, on a 40 kg underpowered airframe", () => {
    const params = {
      mass: 40,
      inertia: 8.4,
      armLength: 0.95,
      gravity: 9.81,
      maxThrustPerRotor: (1.3 * 40 * 9.81) / 2,
      minThrustPerRotor: 0,
      linearDrag: 1.1,
      angularDrag: 0.21,
      maxTilt: (25 * Math.PI) / 180,
      motorTau: 0.085,
    };
    const report = runDesignCheck({
      params,
      gains: autoScalePid(params),
      lqr: DEFAULT_LQR_WEIGHTS,
      mpc: DEFAULT_MPC_WEIGHTS,
      faults: DEFAULT_FAULTS,
    });
    const fix = report.fixes.find((item) => item.id === "raise-thrust");
    expect(fix).toBeDefined();
    expect(fix!.apply.params?.maxThrustPerRotor).toBeGreaterThan(params.maxThrustPerRotor);
    expect(fix!.change).not.toMatch(/→ 30\.0 N/);
  });

  it("labels a healthy-TWR tracking miss as a Tuning Limit", () => {
    const classification = classifyDesign(3.0, [
      {
        id: "nominal",
        name: "Nominal Step Response",
        grade: "fail",
        controllers: [],
      },
    ]);
    expect(classification).toBe("Tuning Limit");
  });
});
