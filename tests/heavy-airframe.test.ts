import { describe, expect, it } from "vitest";
import { runDesignCheck } from "../src/advisor";
import { advisorFromParams } from "../src/analysis/airframe";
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
});
