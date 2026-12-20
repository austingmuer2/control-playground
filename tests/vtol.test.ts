import { describe, expect, it } from "vitest";
import { analyzeCadBuffer } from "../src/cad/analyze";
import { analyzeVtol } from "../src/analysis/vtol";
import { boxMesh, encodeObj, quadMeshes } from "./helpers/meshes";

describe("VTOL hover and wing-loading analyzer", () => {
  it("computes wing loading, stall speed, and pusher margin for a quadplane", async () => {
    const meshes = [
      ...quadMeshes(),
      boxMesh("wing", -0.55, -0.08, 0.0, 0.55, 0.08, 0.02),
      boxMesh("pusher", -0.03, -0.22, -0.02, 0.03, -0.16, 0.02),
      boxMesh("tail", -0.12, -0.28, 0.0, 0.12, -0.22, 0.08),
    ];
    const cad = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(meshes)), "quadplane.obj", {
      units: "m",
      spec: { totalMassKg: 3.2, maxThrustPerMotorN: 14, pusherMaxThrustN: 18, wingCLMax: 1.3 },
    });
    expect(cad.ok).toBe(true);
    if (!cad.ok) return;
    expect(cad.layout).toBe("quadplane_vtol");
    const vtol = analyzeVtol(cad);
    expect(vtol.applicable).toBe(true);
    expect(vtol.wingAreaM2).toBeGreaterThan(0.1);
    expect(vtol.wingLoadingNpm2).toBeGreaterThan(10);
    expect(vtol.stallSpeedMs).toBeGreaterThan(5);
    expect(vtol.pusherThrustToWeight).toBeGreaterThan(0.2);
  });

  it("estimates tailsitter weathercocking risk in hover", async () => {
    const meshes = [
      boxMesh("body", -0.04, -0.04, -0.2, 0.04, 0.04, 0.05),
      boxMesh("wing", -0.45, -0.07, -0.02, 0.45, 0.07, 0.02),
      boxMesh("motor1", 0.18, -0.02, 0.04, 0.22, 0.02, 0.08),
      boxMesh("motor2", -0.22, -0.02, 0.04, -0.18, 0.02, 0.08),
      boxMesh("tail", -0.08, -0.03, -0.28, 0.08, 0.03, -0.2),
    ];
    const cad = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(meshes)), "tailsitter.obj", {
      units: "m",
      spec: { totalMassKg: 1.6, maxThrustPerMotorN: 12 },
    });
    expect(cad.ok).toBe(true);
    if (!cad.ok) return;
    expect(cad.layout).toBe("tailsitter_vtol");
    const vtol = analyzeVtol(cad);
    expect(vtol.tailsitterTipOverRisk).toMatch(/low|medium|high/);
    expect(vtol.weathercockMomentNm).toBeGreaterThan(0);
  });

  it("measures vertical tailsitter wing planform from chord times span", async () => {
    const meshes = [
      boxMesh("body", -0.05, -0.05, -0.25, 0.05, 0.05, 0.05),
      boxMesh("wing", -1.05, -0.02, 0.0, 1.05, 0.02, 1.0),
      boxMesh("motor1", 0.22, -0.03, 0.08, 0.28, 0.03, 0.14),
      boxMesh("motor2", -0.28, -0.03, 0.08, -0.22, 0.03, 0.14),
      boxMesh("tail", -0.08, -0.03, -0.32, 0.08, 0.03, -0.24),
    ];
    const cad = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(meshes)), "tailsitter-vertical.obj", {
      units: "m",
      spec: { totalMassKg: 39.7, maxThrustPerMotorN: 220, wingCLMax: 1.2 },
    });
    expect(cad.ok).toBe(true);
    if (!cad.ok) return;
    expect(cad.layout).toBe("tailsitter_vtol");
    const vtol = analyzeVtol(cad);
    expect(vtol.wingAreaM2).toBeGreaterThan(1.9);
    expect(vtol.wingAreaM2).toBeLessThan(2.4);
    expect(vtol.wingLoadingNpm2).toBeLessThan(250);
  });
});
