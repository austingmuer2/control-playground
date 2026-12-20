import { describe, expect, it } from "vitest";
import { runDesignCheck } from "../src/advisor";
import { advisorFromCad, advisorFromParams } from "../src/analysis/airframe";
import { sweepFailureEnvelope } from "../src/analysis/envelope";
import { analyzeCadBuffer } from "../src/cad/analyze";
import { boxMesh, encodeObj, quadMeshes } from "./helpers/meshes";
import type { TriangleMesh } from "../src/cad/types";
import type { CadAnalysis } from "../src/cad/types";

describe("Claude Code review regressions", () => {
  it("infers 30 inch lift-prop diameter from CAD when the spec omits propDiameterM", async () => {
    const meshes = [
      ...quadMeshes(),
      bladeProp("prop1", 0.95, 0.95, 0.045, 0.763, 0),
      bladeProp("prop2", -0.95, 0.95, 0.045, 0.763, 0),
      bladeProp("prop3", -0.95, -0.95, 0.045, 0.763, 0),
      bladeProp("prop4", 0.95, -0.95, 0.045, 0.763, 0),
      boxMesh("pusher", -0.05, -0.9, -0.02, 0.05, -0.8, 0.02),
    ];
    const cad = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(meshes)), "quadplane-props.obj", {
      units: "m",
      spec: { totalMassKg: 40, maxThrustPerMotorN: 200 },
    });
    expect(cad.ok).toBe(true);
    if (!cad.ok) return;
    expect(cad.propulsion.propDiameterSource).toBe("cad");
    expect(cad.propulsion.propDiameterM).toBeGreaterThan(0.74);
    expect(cad.propulsion.propDiameterM).toBeLessThan(0.79);

    const specified = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(meshes)), "quadplane-props.obj", {
      units: "m",
      spec: { totalMassKg: 40, propDiameterM: 0.5 },
    });
    expect(specified.ok).toBe(true);
    if (!specified.ok) return;
    expect(specified.propulsion.propDiameterSource).toBe("spec");
    expect(specified.propulsion.propDiameterM).toBeCloseTo(0.5, 6);
  });

  it("measures a rotated 2-blade 0.763 m prop from vertex radius, not the axis-aligned bbox", async () => {
    const yaw = (37 * Math.PI) / 180;
    const meshes = [
      ...quadMeshes(),
      bladeProp("prop1", 0.95, 0.95, 0.045, 0.763, yaw),
      bladeProp("prop2", -0.95, 0.95, 0.045, 0.763, yaw),
      bladeProp("prop3", -0.95, -0.95, 0.045, 0.763, yaw),
      bladeProp("prop4", 0.95, -0.95, 0.045, 0.763, yaw),
    ];
    const cad = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(meshes)), "rotated-props.obj", {
      units: "m",
      spec: { totalMassKg: 40 },
    });
    expect(cad.ok).toBe(true);
    if (!cad.ok) return;
    const prop = cad.parts.find((part) => part.name === "prop1")!;
    const bboxSpan = Math.max(prop.boundingBox.max.x - prop.boundingBox.min.x, prop.boundingBox.max.y - prop.boundingBox.min.y);
    expect(bboxSpan).toBeLessThan(0.7);
    expect(cad.propulsion.propDiameterSource).toBe("cad");
    expect(cad.propulsion.propDiameterM).toBeGreaterThan(0.75);
    expect(cad.propulsion.propDiameterM).toBeLessThan(0.78);
  });

  it("honors motorTau in failure-envelope sweeps", () => {
    const weak = {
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
    const lagged = sweepFailureEnvelope(weak, { iterations: 2, horizonS: 1.4 });
    const ideal = sweepFailureEnvelope({ ...weak, motorTau: 0 }, { iterations: 2, horizonS: 1.4 });
    const laggedGust = Math.max(lagged.axes[0]!.pid ?? -1, lagged.axes[0]!.lqr ?? -1, lagged.axes[0]!.mpc ?? -1);
    const idealGust = Math.max(ideal.axes[0]!.pid ?? -1, ideal.axes[0]!.lqr ?? -1, ideal.axes[0]!.mpc ?? -1);
    expect(laggedGust).toBeLessThan(25);
    expect(laggedGust).toBeLessThanOrEqual(idealGust + 1e-6);
  });

  it("passes nominal, gust, and sag on a 40 kg T/W 2.0 85 ms lag airframe", () => {
    const params = {
      mass: 40,
      inertia: 8.4,
      armLength: 0.95,
      gravity: 9.81,
      maxThrustPerRotor: (2.0 * 40 * 9.81) / 2,
      minThrustPerRotor: 0,
      linearDrag: 1.1,
      angularDrag: 0.21,
      maxTilt: (25 * Math.PI) / 180,
      motorTau: 0.085,
    };
    const report = runDesignCheck(advisorFromParams(params));
    for (const id of ["nominal", "gust", "sag"] as const) {
      const test = report.tests.find((row) => row.id === id);
      expect(test?.grade).toBe("pass");
      expect(test?.controllers.every((row) => row.grade === "pass" && !row.crashed && !row.diverged)).toBe(true);
    }
    expect(report.classification).not.toBe("Hardware Choke Point");
    expect(report.passingTests).toBeGreaterThan(0);
  });

  it("keeps thrust and ESC fixes independent and refuses impossible mass cuts", () => {
    const cad = heavyQuadplaneCad();
    const input = advisorFromCad(cad);
    const report = runDesignCheck(input);
    const thrust = report.fixes.find((fix) => fix.id === "raise-thrust");
    expect(thrust?.apply.params?.motorTau).toBeUndefined();
    expect(thrust?.change).toMatch(/per motor/i);
    expect(thrust?.change).toMatch(/128\.0 N/);
    expect(thrust?.change).not.toMatch(/^Increase Max Rotor Thrust: 256/);
    const mass = report.fixes.find((fix) => fix.id === "reduce-mass");
    expect(mass).toBeUndefined();
    const esc = report.fixes.find((fix) => fix.id === "reduce-lag");
    if (esc) {
      expect(esc.change).not.toMatch(/→ 35 ms/);
      expect(esc.apply.params?.motorTau).toBeGreaterThanOrEqual(0.06);
    }
  });
});

function bladeProp(name: string, cx: number, cy: number, cz: number, diameter: number, yawRad: number): TriangleMesh {
  const half = diameter / 2;
  const mesh = boxMesh(name, -half, -0.02, -0.005, half, 0.02, 0.005);
  const c = Math.cos(yawRad);
  const s = Math.sin(yawRad);
  const positions = new Float64Array(mesh.positions.length);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i]!;
    const y = mesh.positions[i + 1]!;
    positions[i] = cx + c * x - s * y;
    positions[i + 1] = cy + s * x + c * y;
    positions[i + 2] = cz + mesh.positions[i + 2]!;
  }
  return { name, positions, indices: mesh.indices };
}

function heavyQuadplaneCad(): CadAnalysis {
  return {
    ok: true,
    source: "quadplane-40kg",
    format: "step",
    unitsDetected: "mm",
    unitsSource: "step-occt-mm",
    outputUnits: { length: "m", mass: "kg", inertia: "kg·m²" },
    unitsNote: "SI",
    frame: "z-up",
    layout: "quadplane_vtol",
    layoutEvidence: ["synthetic"],
    parts: [
      {
        name: "battery",
        role: "battery",
        triangleCount: 12,
        boundingBox: { min: { x: -0.2, y: -0.1, z: -0.1 }, max: { x: 0.2, y: 0.1, z: 0 } },
        surfaceAreaM2: 0.2,
        signedVolumeM3: 0.008,
        volumeM3: 0.008,
        centroid: { x: 0, y: 0, z: -0.05 },
        inertiaCg: [
          [0.1, 0, 0],
          [0, 0.1, 0],
          [0, 0, 0.1],
        ],
        massKg: 14.2,
      },
      {
        name: "payload",
        role: "payload",
        triangleCount: 12,
        boundingBox: { min: { x: -0.15, y: -0.15, z: -0.2 }, max: { x: 0.15, y: 0.15, z: -0.1 } },
        surfaceAreaM2: 0.2,
        signedVolumeM3: 0.009,
        volumeM3: 0.009,
        centroid: { x: 0, y: 0, z: -0.15 },
        inertiaCg: [
          [0.1, 0, 0],
          [0, 0.1, 0],
          [0, 0, 0.1],
        ],
        massKg: 8.15,
      },
    ],
    assembly: {
      massKg: 40.3,
      volumeM3: 0.25,
      centroid: { x: 0, y: 0, z: 0 },
      inertiaCg: [
        [8.4, 0, 0],
        [0, 8.4, 0],
        [0, 0, 8.4],
      ],
      boundingBox: { min: { x: -1.2, y: -1.2, z: -0.3 }, max: { x: 1.2, y: 1.2, z: 0.3 } },
      uniformDensity: false,
      densityKgM3: null,
    },
    rotors: [
      { name: "motor1", position: { x: 0.95, y: 0.95, z: 0 }, spin: 1 },
      { name: "motor2", position: { x: -0.95, y: 0.95, z: 0 }, spin: -1 },
      { name: "motor3", position: { x: -0.95, y: -0.95, z: 0 }, spin: 1 },
      { name: "motor4", position: { x: 0.95, y: -0.95, z: 0 }, spin: -1 },
    ],
    propulsion: {
      maxThrustPerMotorN: 128,
      propDiameterM: 0.763,
      propDiameterSource: "cad",
      escTauS: 0.085,
      pusherMaxThrustN: 80,
      wingCLMax: 1.2,
    },
    warnings: [],
    unmatchedPartMassKeys: [],
  };
}
