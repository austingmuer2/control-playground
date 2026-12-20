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
});

async function analyzeWinged(
  meshes: TriangleMesh[],
  spec: {
    totalMassKg: number;
    maxThrustPerMotorN: number;
    propDiameterM?: number;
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
