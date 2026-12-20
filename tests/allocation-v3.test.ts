import { describe, expect, it } from "vitest";
import { analyzeCadBuffer } from "../src/cad/analyze";
import { analyzeAllocation } from "../src/analysis/allocation";
import { encodeObj } from "./helpers/meshes";
import { hexMeshes, quadMeshes } from "./helpers/meshes";

describe("3D control allocation and motor-out survivability", () => {
  it("builds a 4xN effectiveness matrix and flags quadrotor motor-out as unsurvivable", async () => {
    const cad = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(quadMeshes())), "quad.obj", {
      units: "m",
      spec: { totalMassKg: 1.4, maxThrustPerMotorN: 8 },
    });
    expect(cad.ok).toBe(true);
    if (!cad.ok) return;
    const report = analyzeAllocation(cad);
    expect(report.matrix).toHaveLength(4);
    expect(report.matrix[0]).toHaveLength(4);
    expect(report.hoverFeasible).toBe(true);
    expect(report.survivesSingleMotorOut).toBe(false);
    expect(report.motorOut).toHaveLength(4);
  });

  it("shows a hexrotor surviving every single-motor-out case", async () => {
    const cad = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(hexMeshes())), "hex.obj", {
      units: "m",
      spec: { totalMassKg: 1.8, maxThrustPerMotorN: 9 },
    });
    expect(cad.ok).toBe(true);
    if (!cad.ok) return;
    const report = analyzeAllocation(cad);
    expect(report.rotorCount).toBe(6);
    expect(report.hoverThrottle).toBeLessThan(0.7);
    expect(report.survivesSingleMotorOut).toBe(true);
    expect(report.motorOut.every((row) => row.survives)).toBe(true);
  });
});
