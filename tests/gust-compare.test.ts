import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cadToPlant } from "../src/analysis/airframe";
import { compareMarkdown } from "../src/analysis/compare";
import { sweepFailureEnvelope } from "../src/analysis/envelope";
import { hoverGustLoads } from "../src/analysis/hoverAero";
import { analyzeCadBuffer } from "../src/cad/analyze";
import { encodeAsciiStl } from "../src/cad/stl";
import { runCompare } from "../src/cli/engine";
import { callMcpTool, MCP_TOOLS } from "../src/mcp/tools";
import { boxMesh, encodeObj, quadMeshes } from "./helpers/meshes";
import type { TriangleMesh } from "../src/cad/types";

describe("winged VTOL hover gust loads", () => {
  it("puts a 40 kg, 1.5 m² quadplane gust breakpoint well below the 25 m/s ceiling", async () => {
    const meshes = wingedQuadplaneMeshes();
    const cad = await analyzeCadBuffer(new TextEncoder().encode(encodeObj(meshes)), "quadplane-40kg.obj", {
      units: "m",
      spec: { totalMassKg: 40, maxThrustPerMotorN: 220, propDiameterM: 0.5, escTauS: 0.05, pusherMaxThrustN: 140 },
    });
    expect(cad.ok).toBe(true);
    if (!cad.ok) return;
    expect(cad.layout).toBe("quadplane_vtol");
    const plant = cadToPlant(cad);
    expect(plant.hoverWingAreaM2 ?? 0).toBeGreaterThan(1.4);
    expect(plant.hoverWingAreaM2 ?? 0).toBeLessThan(1.7);
    const loads = hoverGustLoads(plant, 12);
    expect(loads.fx).toBeGreaterThan(80);
    expect(Math.abs(loads.torque ?? 0)).toBeGreaterThan(1);
    const envelope = sweepFailureEnvelope(plant, { iterations: 4, horizonS: 1.5, dt: 1 / 240 });
    const gust = envelope.axes.find((axis) => axis.axis === "gustMs")!;
    const ceiling = Math.max(gust.pid ?? -1, gust.lqr ?? -1, gust.mpc ?? -1);
    expect(ceiling).toBeGreaterThan(0);
    expect(ceiling).toBeLessThan(25);
    expect(envelope.notes.some((note) => /wing/i.test(note))).toBe(true);
  }, 30000);
});

describe("CAD revision compare", () => {
  it("reports improved/regressed/unchanged metrics and a markdown table", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cp-compare-"));
    const a = join(dir, "rev-a.obj");
    const b = join(dir, "rev-b.obj");
    writeFileSync(a, encodeObj(compareMeshes(0.22, 0.18)));
    writeFileSync(b, encodeObj(compareMeshes(0.26, 0.10)));
    const spec = join(dir, "spec.json");
    writeFileSync(
      spec,
      JSON.stringify({
        totalMassKg: 3.6,
        maxThrustPerMotorN: 18,
        propDiameterM: 0.254,
        partMasses: { body: 1.2, wing: 0.8, tail: 0.2, battery: 0.7, payload: 0.4, motor1: 0.075, motor2: 0.075, motor3: 0.075, motor4: 0.075 },
      }),
    );
    const report = await runCompare(a, b, { specPathA: spec, specPathB: spec, units: "m" });
    expect(report.rows.map((row) => row.metric)).toEqual([
      "mass",
      "hover T/W",
      "loaded static pitch margin",
      "empty static pitch margin",
      "min prop-to-airframe clearance",
      "pusher ground clearance",
      "gust ceiling",
      "battery sag ceiling",
      "stress suite score",
      "overall verdict",
    ]);
    expect(report.improved.length + report.regressed.length + report.unchanged.length).toBe(report.rows.length);
    const md = compareMarkdown(report);
    expect(md).toMatch(/CAD revision comparison/);
    expect(md).toMatch(/loaded static pitch margin/);
    expect(md).toMatch(/Improved:/);
    expect(report.a.loadedStaticMarginPct).not.toBeNull();
    expect(report.b.minPropAirframeClearanceM).not.toBeNull();
  }, 60000);

  it("exposes compare_revisions on the MCP tool list", async () => {
    expect(MCP_TOOLS.map((tool) => tool.name)).toContain("compare_revisions");
    const dir = mkdtempSync(join(tmpdir(), "cp-mcp-compare-"));
    const a = join(dir, "a.stl");
    const b = join(dir, "b.stl");
    writeFileSync(a, encodeAsciiStl(quadMeshes()));
    writeFileSync(b, encodeAsciiStl(quadMeshes()));
    const result = (await callMcpTool("compare_revisions", { pathA: a, pathB: b, units: "m" })) as {
      unchanged: string[];
      a: { massKg: number };
      b: { massKg: number };
    };
    expect(result.a.massKg).toBeCloseTo(result.b.massKg, 5);
    expect(result.unchanged).toContain("mass");
  }, 60000);
});

function wingedQuadplaneMeshes(): TriangleMesh[] {
  return [
    boxMesh("body", -0.12, -0.55, -0.08, 0.12, 0.18, 0.08),
    boxMesh("wing", -1.25, -0.30, 0.00, 1.25, 0.30, 0.04),
    boxMesh("tail", -0.28, -0.72, 0.00, 0.28, -0.58, 0.03),
    boxMesh("pusher", -0.04, -0.82, -0.03, 0.04, -0.74, 0.03),
    boxMesh("battery", -0.08, -0.10, -0.12, 0.08, 0.06, -0.08),
    boxMesh("motor1", 0.62, 0.55, 0.02, 0.70, 0.63, 0.08),
    boxMesh("motor2", -0.70, 0.55, 0.02, -0.62, 0.63, 0.08),
    boxMesh("motor3", -0.70, -0.63, 0.02, -0.62, -0.55, 0.08),
    boxMesh("motor4", 0.62, -0.63, 0.02, 0.70, -0.55, 0.08),
  ];
}

function compareMeshes(propX: number, payloadX: number): TriangleMesh[] {
  return [
    boxMesh("body", -0.08, -0.30, -0.04, 0.10, 0.12, 0.04),
    boxMesh("wing", -0.75, -0.10, 0.00, 0.75, 0.10, 0.02),
    boxMesh("tail", -0.14, -0.40, 0.00, 0.14, -0.32, 0.06),
    boxMesh("pusher", -0.03, -0.46, 0.02, 0.03, -0.40, 0.10),
    boxMesh("battery", -0.05, -0.04, -0.08, 0.05, 0.04, -0.04),
    boxMesh("payload", payloadX - 0.04, -0.04, -0.09, payloadX + 0.04, 0.04, -0.04),
    boxMesh("leg", -0.03, -0.03, -0.14, 0.03, 0.03, -0.04),
    boxMesh("motor1", propX, 0.20, 0.01, propX + 0.04, 0.24, 0.04),
    boxMesh("motor2", -propX - 0.04, 0.20, 0.01, -propX, 0.24, 0.04),
    boxMesh("motor3", -propX - 0.04, -0.24, 0.01, -propX, -0.20, 0.04),
    boxMesh("motor4", propX, -0.24, 0.01, propX + 0.04, -0.20, 0.04),
  ];
}
