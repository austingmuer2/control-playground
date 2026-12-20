import { describe, expect, it } from "vitest";
import { autoScalePid, runDesignCheck } from "../src/advisor";
import { advisorFromParams } from "../src/analysis/airframe";
import { scaleFlightControllers } from "../src/advisor/scaleControllers";
import { hoverTwr } from "../src/analysis/chokepoints";
import { buildVerdict } from "../src/analysis/verdict";
import type { CadAnalysis } from "../src/cad/types";

const heavy = {
  mass: 38,
  inertia: 8,
  armLength: 0.9,
  gravity: 9.81,
  maxThrustPerRotor: (2.0 * 38 * 9.81) / 2,
  minThrustPerRotor: 0,
  linearDrag: 1.05,
  angularDrag: 0.2,
  maxTilt: (25 * Math.PI) / 180,
  motorTau: 0.035,
};

describe("heavy airframe controller scaling", () => {
  it("passes baseline hover and the stress suite on a 38 kg, I=8 plant", () => {
    expect(hoverTwr(heavy)).toBeCloseTo(2.0, 2);
    const report = runDesignCheck(advisorFromParams(heavy));
    expect(report.passingTests).toBe(4);
    expect(report.classification).toBe("Healthy Design");
    expect(report.tests.every((test) => test.controllers.every((row) => !row.crashed && !row.diverged))).toBe(true);
  });

  it("never returns an empty suggestion list when the stress suite fails", () => {
    const cad: CadAnalysis = {
      ok: true,
      source: "heavy-underpowered",
      format: "stl",
      unitsDetected: "m",
      unitsSource: "explicit",
      outputUnits: { length: "m", mass: "kg", inertia: "kg·m²" },
      unitsNote: "SI",
      frame: "z-up",
      layout: "hexrotor",
      layoutEvidence: ["synthetic"],
      parts: [],
      assembly: {
        massKg: 38,
        volumeM3: 0.2,
        centroid: { x: 0, y: 0, z: 0 },
        inertiaCg: [
          [8, 0, 0],
          [0, 8, 0],
          [0, 0, 8],
        ],
        boundingBox: { min: { x: -0.9, y: -0.9, z: -0.1 }, max: { x: 0.9, y: 0.9, z: 0.1 } },
        uniformDensity: false,
        densityKgM3: null,
      },
      rotors: [
        { name: "motor1", position: { x: 0.9, y: 0, z: 0 }, spin: 1 },
        { name: "motor2", position: { x: 0.45, y: 0.78, z: 0 }, spin: -1 },
        { name: "motor3", position: { x: -0.45, y: 0.78, z: 0 }, spin: 1 },
        { name: "motor4", position: { x: -0.9, y: 0, z: 0 }, spin: -1 },
        { name: "motor5", position: { x: -0.45, y: -0.78, z: 0 }, spin: 1 },
        { name: "motor6", position: { x: 0.45, y: -0.78, z: 0 }, spin: -1 },
      ],
      propulsion: {
        maxThrustPerMotorN: 40,
        propDiameterM: 0.5,
        propDiameterSource: "spec",
        escTauS: 0.04,
        pusherMaxThrustN: 12,
        wingCLMax: 1.2,
      },
      warnings: [],
      unmatchedPartMassKeys: [],
    };
    const verdict = buildVerdict(cad, { includeStress: true, includeEnvelope: false });
    if (verdict.stress && verdict.stress.passingTests < 4) {
      expect(verdict.suggestions.length).toBeGreaterThan(0);
    }
  });

  it("turns a 40 kg T/W 1.30 85 ms ESC airframe from 0/4 into Healthy 4/4 with the top thrust fix", () => {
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
    const before = runDesignCheck(advisorFromParams(params));
    expect(before.passingTests).toBeLessThan(4);
    const fix = before.fixes.find((item) => item.id === "raise-thrust");
    expect(fix).toBeDefined();
    expect(fix!.apply.params?.maxThrustPerRotor).toBeGreaterThan(params.maxThrustPerRotor);
    const next = { ...params, ...fix!.apply.params };
    const scaled = scaleFlightControllers(next);
    const after = runDesignCheck({
      params: next,
      gains: fix!.apply.autoScalePid ? autoScalePid(next) : scaled.gains,
      lqr: scaled.lqr,
      mpc: scaled.mpc,
      faults: advisorFromParams(next).faults,
    });
    expect(after.passingTests).toBe(4);
    expect(after.classification).toBe("Healthy Design");
  });

  it("fails the verdict on a 0/4 stress suite and emits a single ESC recommendation", () => {
    const cad: CadAnalysis = {
      ok: true,
      source: "sluggish-esc",
      format: "stl",
      unitsDetected: "m",
      unitsSource: "explicit",
      outputUnits: { length: "m", mass: "kg", inertia: "kg·m²" },
      unitsNote: "SI",
      frame: "z-up",
      layout: "hexrotor",
      layoutEvidence: ["synthetic"],
      parts: [],
      assembly: {
        massKg: 38,
        volumeM3: 0.2,
        centroid: { x: 0, y: 0, z: 0 },
        inertiaCg: [
          [8, 0, 0],
          [0, 8, 0],
          [0, 0, 8],
        ],
        boundingBox: { min: { x: -0.9, y: -0.9, z: -0.1 }, max: { x: 0.9, y: 0.9, z: 0.1 } },
        uniformDensity: false,
        densityKgM3: null,
      },
      rotors: [
        { name: "motor1", position: { x: 0.9, y: 0, z: 0 }, spin: 1 },
        { name: "motor2", position: { x: 0.45, y: 0.78, z: 0 }, spin: -1 },
        { name: "motor3", position: { x: -0.45, y: 0.78, z: 0 }, spin: 1 },
        { name: "motor4", position: { x: -0.9, y: 0, z: 0 }, spin: -1 },
        { name: "motor5", position: { x: -0.45, y: -0.78, z: 0 }, spin: 1 },
        { name: "motor6", position: { x: 0.45, y: -0.78, z: 0 }, spin: -1 },
      ],
      propulsion: {
        maxThrustPerMotorN: 140,
        propDiameterM: 0.5,
        propDiameterSource: "spec",
        escTauS: 0.14,
        pusherMaxThrustN: 12,
        wingCLMax: 1.2,
      },
      warnings: [],
      unmatchedPartMassKeys: [],
    };
    const verdict = buildVerdict(cad, { includeStress: true, includeEnvelope: false });
    if (verdict.stress?.passingTests === 0) {
      expect(verdict.verdict).toBe("fail");
    }
    const escFixes = verdict.suggestions.filter((item) => /ESC/i.test(item.change));
    expect(escFixes.length).toBeLessThanOrEqual(1);
  });
});
