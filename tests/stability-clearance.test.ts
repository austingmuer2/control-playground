import { describe, expect, it } from "vitest";
import { analyzeCadBuffer } from "../src/cad/analyze";
import { analyzeClearance, clearanceSeverity } from "../src/cad/clearance";
import { analyzeStability, evaluateBaySwap } from "../src/cad/stability";
import { buildVerdict } from "../src/analysis/verdict";
import { boxMesh, encodeObj } from "./helpers/meshes";
import type { TriangleMesh } from "../src/cad/types";

describe("empty vs loaded CG and static pitch margin", () => {
  it("detects empty-CG pitch instability that loaded payload mass conceals", async () => {
    const cad = await analyzeWinged(emptyUnstableMeshes(), {
      totalMassKg: 6.4,
      maxThrustPerMotorN: 28,
      partMasses: {
        body: 1.5,
        wing: 1.0,
        tail: 0.22,
        battery: 1.4,
        payload: 1.7,
        motor1: 0.15,
        motor2: 0.15,
        motor3: 0.15,
        motor4: 0.15,
      },
    });
    const stability = analyzeStability(cad);
    expect(stability?.applicable).toBe(true);
    expect(stability!.macM).toBeGreaterThan(0.2);
    expect(stability!.loadedStaticMarginPct).toBeGreaterThan(5);
    expect(stability!.emptyStaticMarginPct).toBeLessThanOrEqual(0);
    const verdict = buildVerdict(cad, { includeStress: false, includeEnvelope: false });
    expect(verdict.chokepoints.some((item) => item.id === "static-margin" && item.severity === "fail")).toBe(true);
  });

  it("quantifies a battery/payload bay swap that restores static margin", async () => {
    const cad = await analyzeWinged(swapMeshes(), {
      totalMassKg: 5.8,
      maxThrustPerMotorN: 26,
      partMasses: {
        body: 1.5,
        wing: 1.0,
        tail: 0.28,
        battery: 1.7,
        payload: 0.64,
        motor1: 0.17,
        motor2: 0.17,
        motor3: 0.17,
        motor4: 0.17,
      },
    });
    const stability = analyzeStability(cad)!;
    expect(Math.min(stability.loadedStaticMarginPct, stability.emptyStaticMarginPct)).toBeLessThan(5);
    const swap = evaluateBaySwap(cad, stability);
    expect(swap.possible).toBe(true);
    expect(swap.fixesMargin).toBe(true);
    expect(swap.swappedLoadedMarginPct ?? -99).toBeGreaterThan(stability.loadedStaticMarginPct);
    const verdict = buildVerdict(cad, { includeStress: false, includeEnvelope: false });
    const suggestion = verdict.suggestions.find((item) => item.id === "swap-battery-payload");
    expect(suggestion).toBeDefined();
    expect(suggestion!.change).toMatch(/Swap battery and payload/i);
    expect(verdict.suggestions.some((item) => item.id === "shift-cg" && /cm/.test(item.change))).toBe(true);
  });
});

describe("3D prop clearance", () => {
  it("measures rotated tight prop-to-wing clearance and pusher ground clearance", async () => {
    const yaw = (37 * Math.PI) / 180;
    const meshes: TriangleMesh[] = [
      boxMesh("body", -0.08, -0.35, -0.04, 0.08, 0.12, 0.04),
      boxMesh("wing", -0.7, -0.1, 0.0, 0.7, 0.1, 0.02),
      boxMesh("tail", -0.12, -0.42, 0.0, 0.12, -0.34, 0.08),
      boxMesh("leg", -0.04, -0.04, -0.16, 0.04, 0.04, -0.04),
      boxMesh("pusher", -0.03, -0.48, -0.11, 0.03, -0.42, 0.01),
      boxMesh("motor1", 0.20, 0.20, 0.01, 0.24, 0.24, 0.04),
      boxMesh("motor2", -0.24, 0.20, 0.01, -0.20, 0.24, 0.04),
      boxMesh("motor3", -0.24, -0.24, 0.01, -0.20, -0.20, 0.04),
      boxMesh("motor4", 0.20, -0.24, 0.01, 0.24, -0.20, 0.04),
      bladeProp("prop1", 0.22, 0.22, 0.045, 0.31, yaw),
      bladeProp("prop2", -0.22, 0.22, 0.045, 0.31, yaw),
      bladeProp("prop3", -0.22, -0.22, 0.045, 0.31, yaw),
      bladeProp("prop4", 0.22, -0.22, 0.045, 0.31, yaw),
    ];
    const cad = await analyzeWinged(meshes, {
      totalMassKg: 3.4,
      maxThrustPerMotorN: 16,
      propDiameterM: 0.31,
    });
    const clearance = analyzeClearance(cad);
    expect(clearance.applicable).toBe(true);
    expect(clearance.rotors).toHaveLength(4);
    expect(clearance.minPropAirframeClearanceM).not.toBeNull();
    expect(clearance.minPropAirframeClearanceM!).toBeLessThan(0.03);
    expect(clearance.maxSafePropDiameterM!).toBeLessThan(0.31);
    expect(clearance.pusherGroundClearanceM).not.toBeNull();
    expect(clearance.pusherGroundClearanceM!).toBeLessThan(0.12);
    expect(clearanceSeverity(clearance)).toMatch(/warn|fail/);
    const verdict = buildVerdict(cad, { includeStress: false, includeEnvelope: false });
    expect(verdict.chokepoints.some((item) => item.id === "prop-clearance")).toBe(true);
  });

  it("does not shrink maxSafePropDiameterM for booms sitting below the rotor disc band", async () => {
    const meshes: TriangleMesh[] = [
      boxMesh("body", -0.06, -0.06, -0.03, 0.06, 0.06, 0.03),
      boxMesh("arm1", 0.05, -0.015, 0.00, 0.52, 0.015, 0.04),
      boxMesh("arm2", -0.52, -0.015, 0.00, -0.05, 0.015, 0.04),
      boxMesh("arm3", -0.015, 0.05, 0.00, 0.015, 0.52, 0.04),
      boxMesh("arm4", -0.015, -0.52, 0.00, 0.015, -0.05, 0.04),
      boxMesh("arm5", 0.04, 0.04, 0.00, 0.40, 0.46, 0.04),
      boxMesh("arm6", -0.46, -0.40, 0.00, -0.04, -0.04, 0.04),
      boxMesh("motor1", 0.50, -0.02, 0.07, 0.54, 0.02, 0.10),
      boxMesh("motor2", -0.54, -0.02, 0.07, -0.50, 0.02, 0.10),
      boxMesh("motor3", -0.02, 0.50, 0.07, 0.02, 0.54, 0.10),
      boxMesh("motor4", -0.02, -0.54, 0.07, 0.02, -0.50, 0.10),
      boxMesh("motor5", 0.36, 0.36, 0.07, 0.40, 0.40, 0.10),
      boxMesh("motor6", -0.40, -0.40, 0.07, -0.36, -0.36, 0.10),
      bladeProp("prop1", 0.52, 0.00, 0.105, 0.763, 0),
      bladeProp("prop2", -0.52, 0.00, 0.105, 0.763, 0),
      bladeProp("prop3", 0.00, 0.52, 0.105, 0.763, 0),
      bladeProp("prop4", 0.00, -0.52, 0.105, 0.763, 0),
      bladeProp("prop5", 0.38, 0.38, 0.105, 0.763, 0.4),
      bladeProp("prop6", -0.38, -0.38, 0.105, 0.763, 0.4),
    ];
    const cad = await analyzeWinged(meshes, {
      totalMassKg: 4.8,
      maxThrustPerMotorN: 18,
      propDiameterM: 0.763,
    });
    const clearance = analyzeClearance(cad);
    expect(clearance.maxSafePropDiameterM).not.toBeNull();
    expect(clearance.maxSafePropDiameterM!).toBeGreaterThan(0.7);
    expect(clearance.rotors.every((rotor) => rotor.maxSafePropDiameterM > 0.7)).toBe(true);
    expect(clearance.minPropAirframeClearanceM!).toBeGreaterThan(0.03);
    const verdict = buildVerdict(cad, { includeStress: false, includeEnvelope: false });
    expect(verdict.suggestions.some((item) => item.id === "shrink-prop")).toBe(false);
  });
});

describe("V-tail effective area and tailsitter Z-axis stability", () => {
  it("uses V-tail horizontal projected area and flags empty-CG instability with a bay-swap fix", async () => {
    const cad = await analyzeWinged(vTailQuadplaneMeshes(), {
      totalMassKg: 12.4,
      maxThrustPerMotorN: 55,
      pusherMaxThrustN: 40,
      partMasses: {
        body: 2.4,
        wing: 2.2,
        tail_1: 0.28,
        tail_2: 0.28,
        tail_fit_l: 0.04,
        tail_fit_r: 0.04,
        battery: 1.9,
        payload: 4.1,
        pusher: 0.2,
        motor1: 0.25,
        motor2: 0.25,
        motor3: 0.25,
        motor4: 0.25,
      },
    });
    expect(cad.layout).toBe("quadplane_vtol");
    const stability = analyzeStability(cad)!;
    expect(stability.applicable).toBe(true);
    expect(stability.tailAreaM2).toBeGreaterThan(0.14);
    expect(stability.tailAreaM2).toBeLessThan(0.18);
    expect(stability.tailVolume).toBeGreaterThan(0.28);
    expect(stability.tailVolume).toBeLessThan(0.42);
    expect(stability.neutralPointMacPct).toBeGreaterThan(40);
    expect(stability.neutralPointMacPct).toBeLessThan(50);
    expect(stability.loadedCgMacPct).toBeGreaterThan(12);
    expect(stability.loadedCgMacPct).toBeLessThan(32);
    expect(stability.emptyCgMacPct).toBeGreaterThan(40);
    expect(stability.emptyStaticMarginPct).toBeLessThanOrEqual(0);
    expect(stability.emptyStaticMarginPct).toBeGreaterThan(-20);
    const swap = evaluateBaySwap(cad, stability);
    expect(swap.possible).toBe(true);
    expect(swap.fixesMargin).toBe(true);
    const verdict = buildVerdict(cad, { includeStress: false, includeEnvelope: false });
    expect(verdict.chokepoints.some((item) => item.id === "static-margin" && item.severity === "fail")).toBe(true);
    expect(verdict.suggestions.some((item) => item.id === "swap-battery-payload")).toBe(true);
  });

  it("uses CAD Z as the longitudinal axis for a vertical-wing tailsitter", async () => {
    const cad = await analyzeWinged(verticalTailsitterMeshes(), {
      totalMassKg: 6.38,
      maxThrustPerMotorN: 28,
      partMasses: {
        body: 1.3,
        wing_l: 0.5,
        wing_r: 0.5,
        tail: 0.16,
        battery: 3.15,
        payload: 0.27,
        motor1: 0.25,
        motor2: 0.25,
      },
    });
    expect(cad.layout).toBe("tailsitter_vtol");
    const stability = analyzeStability(cad)!;
    expect(stability.longitudinalAxis).toBe("z");
    expect(stability.macM).toBeGreaterThan(0.28);
    expect(stability.macM).toBeLessThan(0.42);
    expect(stability.wingLeX).toBeCloseTo(0.52, 2);
    expect(stability.loadedStaticMarginPct).toBeGreaterThan(0);
    expect(Math.abs(stability.loadedStaticMarginPct + 27.6)).toBeGreaterThan(10);
  });
});

async function analyzeWinged(
  meshes: TriangleMesh[],
  spec: {
    totalMassKg: number;
    maxThrustPerMotorN: number;
    propDiameterM?: number;
    pusherMaxThrustN?: number;
    partMasses?: Record<string, number>;
  },
) {
  const cad = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(meshes)), "winged.obj", {
    units: "m",
    spec,
  });
  expect(cad.ok).toBe(true);
  if (!cad.ok) throw new Error(cad.error);
  return cad;
}

function emptyUnstableMeshes(): TriangleMesh[] {
  return [
    boxMesh("body", -0.05, -0.05, -0.03, 0.08, 0.05, 0.03),
    boxMesh("battery", 0.16, -0.04, -0.07, 0.28, 0.04, -0.03),
    boxMesh("payload", -0.24, -0.06, -0.08, -0.10, 0.06, -0.02),
    boxMesh("wing", -0.05, -0.85, 0.0, 0.28, 0.85, 0.02),
    boxMesh("tail", 0.72, -0.2, 0.0, 0.86, 0.2, 0.015),
    boxMesh("pusher", 0.34, -0.03, -0.02, 0.40, 0.03, 0.02),
    boxMesh("motor1", 0.155, 0.155, 0.01, 0.185, 0.185, 0.04),
    boxMesh("motor2", -0.185, 0.155, 0.01, -0.155, 0.185, 0.04),
    boxMesh("motor3", -0.185, -0.185, 0.01, -0.155, -0.155, 0.04),
    boxMesh("motor4", 0.155, -0.185, 0.01, 0.185, -0.155, 0.04),
  ];
}

function swapMeshes(): TriangleMesh[] {
  return [
    boxMesh("body", -0.08, -0.05, -0.03, 0.10, 0.05, 0.03),
    boxMesh("battery", 0.22, -0.04, -0.07, 0.34, 0.04, -0.03),
    boxMesh("payload", -0.26, -0.05, -0.08, -0.12, 0.05, -0.02),
    boxMesh("wing", -0.04, -0.8, 0.0, 0.26, 0.8, 0.02),
    boxMesh("tail", 0.78, -0.22, 0.0, 0.94, 0.22, 0.015),
    boxMesh("pusher", 0.36, -0.03, -0.02, 0.42, 0.03, 0.02),
    boxMesh("motor1", 0.16, 0.22, 0.01, 0.20, 0.26, 0.04),
    boxMesh("motor2", -0.20, 0.22, 0.01, -0.16, 0.26, 0.04),
    boxMesh("motor3", -0.20, -0.26, 0.01, -0.16, -0.22, 0.04),
    boxMesh("motor4", 0.16, -0.26, 0.01, 0.20, -0.22, 0.04),
  ];
}

function vTailQuadplaneMeshes(): TriangleMesh[] {
  return [
    boxMesh("body", -0.10, -0.08, -0.05, 0.16, 0.08, 0.05),
    boxMesh("wing", -0.05, -1.40, 0.00, 0.40, 1.40, 0.03),
    boxMesh("tail_1", 1.22, 0.04, 0.02, 1.434, 0.616, 0.452),
    boxMesh("tail_2", 1.22, -0.616, 0.02, 1.434, -0.04, 0.452),
    boxMesh("tail_fit_l", 1.20, 0.02, 0.00, 1.24, 0.06, 0.04),
    boxMesh("tail_fit_r", 1.20, -0.06, 0.00, 1.24, -0.02, 0.04),
    boxMesh("battery", 0.04, -0.05, -0.10, 0.18, 0.05, -0.05),
    boxMesh("payload", -0.42, -0.06, -0.10, -0.22, 0.06, -0.04),
    boxMesh("pusher", 0.58, -0.03, -0.02, 0.64, 0.03, 0.02),
    boxMesh("motor1", 0.18, 0.55, 0.02, 0.22, 0.59, 0.06),
    boxMesh("motor2", -0.22, 0.55, 0.02, -0.18, 0.59, 0.06),
    boxMesh("motor3", -0.22, -0.59, 0.02, -0.18, -0.55, 0.06),
    boxMesh("motor4", 0.18, -0.59, 0.02, 0.22, -0.55, 0.06),
  ];
}

function verticalTailsitterMeshes(): TriangleMesh[] {
  return [
    boxMesh("body", -0.05, -0.05, 0.22, 0.05, 0.05, 0.50),
    boxMesh("wing_l", -0.021, 0.04, 0.16, 0.021, 0.78, 0.52),
    boxMesh("wing_r", -0.021, -0.78, 0.16, 0.021, -0.04, 0.52),
    boxMesh("tail", -0.03, -0.28, 0.00, 0.03, 0.28, 0.14),
    boxMesh("battery", -0.03, -0.03, 0.44, 0.03, 0.03, 0.52),
    boxMesh("payload", -0.03, -0.03, 0.40, 0.03, 0.03, 0.48),
    boxMesh("motor1", -0.02, 0.22, 0.50, 0.02, 0.26, 0.56),
    boxMesh("motor2", -0.02, -0.26, 0.50, 0.02, -0.22, 0.56),
  ];
}

function bladeProp(name: string, cx: number, cy: number, cz: number, diameter: number, yawRad: number): TriangleMesh {
  const half = diameter / 2;
  const mesh = boxMesh(name, -half, -0.015, -0.004, half, 0.015, 0.004);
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
