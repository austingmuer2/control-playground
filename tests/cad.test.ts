import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeCadBuffer } from "../src/cad/analyze";
import { encodeGlb } from "../src/cad/glb";
import { computeMassProperties } from "../src/cad/mesh";
import { encodeAsciiStl } from "../src/cad/stl";
import { boxMesh, encodeBinaryStl, encodeObj, hexMeshes, quadMeshes } from "./helpers/meshes";

describe("CAD parsers and mass properties", () => {
  it("parses ASCII and binary STL cubes and recovers volume/CG", async () => {
    const cube = boxMesh("body", 0, 0, 0, 0.1, 0.1, 0.1);
    const ascii = new TextEncoder().encode(encodeAsciiStl([cube]));
    const binary = encodeBinaryStl(cube);
    const asciiResult = await analyzeCadBuffer(ascii, "cube.stl", { units: "m", spec: { totalMassKg: 1 } });
    const binaryResult = await analyzeCadBuffer(binary, "cube.stl", { units: "m", spec: { totalMassKg: 1 } });
    expect(asciiResult.ok).toBe(true);
    expect(binaryResult.ok).toBe(true);
    if (!asciiResult.ok || !binaryResult.ok) return;
    expect(asciiResult.assembly.volumeM3).toBeCloseTo(0.001, 6);
    expect(asciiResult.assembly.centroid.x).toBeCloseTo(0.05, 5);
    expect(binaryResult.parts[0]!.triangleCount).toBe(12);
    const props = computeMassProperties(cube, 1000);
    expect(props.inertiaCg[0][0]).toBeCloseTo((1 / 12) * 1 * (0.1 ** 2 + 0.1 ** 2), 5);
  });

  it("parses named OBJ solids and detects a hex layout", async () => {
    const obj = encodeObj(hexMeshes());
    const result = await analyzeCadBuffer(new TextEncoder().encode(obj), "hex.obj", {
      units: "m",
      spec: { totalMassKg: 2.2, maxThrustPerMotorN: 9 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout).toBe("hexrotor");
    expect(result.parts.filter((part) => part.role === "motor")).toHaveLength(6);
    expect(result.assembly.uniformDensity).toBe(true);
    expect(result.warnings.some((warning) => /uniform-density/i.test(warning))).toBe(true);
  });

  it("parses a GLB cube", async () => {
    const glb = encodeGlb(boxMesh("body", -0.05, -0.05, -0.05, 0.05, 0.05, 0.05));
    const result = await analyzeCadBuffer(glb, "cube.glb", { units: "m", spec: { totalMassKg: 0.4 } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.assembly.volumeM3).toBeCloseTo(0.001, 5);
  });

  it("returns a structured IPT export error", async () => {
    const result = await analyzeCadBuffer(new Uint8Array([1, 2, 3]), "airframe.ipt");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("IPT_PROPRIETARY");
    expect(result.exportSteps?.join(" ")).toMatch(/File -> Export -> CAD Format -> STEP/);
  });

  it("imports a real ISO 10303-21 STEP cube and recovers SI volume, CG, and inertia", async () => {
    const buffer = new Uint8Array(readFileSync("fixtures/cad/cube-10mm.step"));
    const result = await analyzeCadBuffer(buffer, "cube-10mm.step", { spec: { totalMassKg: 1 } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.format).toBe("step");
    expect(result.unitsSource).toBe("step-occt-mm");
    expect(result.assembly.volumeM3).toBeCloseTo(1e-6, 8);
    expect(result.assembly.centroid.y).toBeCloseTo(0.005, 4);
    const ixx = result.assembly.inertiaCg[0][0];
    expect(ixx).toBeCloseTo((1 / 12) * (0.01 ** 2 + 0.01 ** 2), 6);
  });

  it("detects a multi-part quadrotor layout from a named STEP assembly", async () => {
    const buffer = new Uint8Array(readFileSync("fixtures/cad/quad-layout.step"));
    const result = await analyzeCadBuffer(buffer, "quad-layout.step", {
      spec: { totalMassKg: 1.4, maxThrustPerMotorN: 8.5 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.parts.length).toBeGreaterThanOrEqual(6);
    expect(result.layout).toBe("quadrotor");
    expect(result.rotors).toHaveLength(4);
    expect(result.parts.some((part) => part.name === "motor1")).toBe(true);
    expect(result.assembly.massKg).toBeCloseTo(1.4, 6);
  });

  it("always converts STEP millimetres to metres even if --units m is passed", async () => {
    const buffer = new Uint8Array(readFileSync("fixtures/cad/cube-10mm.step"));
    const result = await analyzeCadBuffer(buffer, "cube-10mm.step", { units: "m", spec: { totalMassKg: 1 } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unitsDetected).toBe("mm");
    expect(result.outputUnits.length).toBe("m");
    expect(result.assembly.volumeM3).toBeCloseTo(1e-6, 8);
    expect(result.warnings.some((warning) => /--units m was ignored/i.test(warning))).toBe(true);
  });

  it("warns on unmatched partMasses keys and fails when assigned mass is zero", async () => {
    const obj = encodeObj([boxMesh("body", 0, 0, 0, 0.1, 0.1, 0.1), boxMesh("battery", 0, 0, -0.04, 0.04, 0.04, 0)]);
    const warned = await analyzeCadBuffer(new TextEncoder().encode(obj), "parts.obj", {
      units: "m",
      spec: { partMasses: { BODY: 0.4, batttery: 0.2 }, totalMassKg: 0.8 },
    });
    expect(warned.ok).toBe(true);
    if (!warned.ok) return;
    expect(warned.unmatchedPartMassKeys).toContain("batttery");
    expect(warned.warnings.some((warning) => /unmatchedPartMassKeys/.test(warning))).toBe(true);
    expect(warned.parts.find((part) => part.name === "body")?.massKg).toBeCloseTo(0.4, 6);

    const failed = await analyzeCadBuffer(new TextEncoder().encode(obj), "parts.obj", {
      units: "m",
      spec: { partMasses: { nope: 1.2 } },
    });
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(failed.error).toMatch(/totalMassKg=0/);
  });

  it("auto-detects millimetre OBJ units from model extent", async () => {
    const obj = encodeObj(quadMeshes("mm"));
    const result = await analyzeCadBuffer(new TextEncoder().encode(obj), "quad-mm.obj", { spec: { totalMassKg: 1.2 } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unitsDetected).toBe("mm");
    const radius = Math.hypot(result.rotors[0]!.position.x, result.rotors[0]!.position.y);
    expect(radius).toBeGreaterThan(0.1);
    expect(radius).toBeLessThan(0.3);
  });
});
