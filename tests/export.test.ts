import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeCadBuffer } from "../src/cad/analyze";
import { encodeAsciiStl } from "../src/cad/stl";
import { parseArgs } from "../src/cli/index";
import { runExport } from "../src/cli/engine";
import {
  convertInertiaToKgM2,
  convertLengthToM,
  convertMassToKg,
  exportHandoff,
  fluToFrdPoint,
  fluToFrdTensor,
  isPositiveDefiniteInertia,
} from "../src/export";
import { callMcpTool, MCP_TOOLS } from "../src/mcp/tools";
import { quadMeshes } from "./helpers/meshes";
import type { CadAnalysis, Mat3, Vec3 } from "../src/cad/types";
import type { ExportDesign } from "../src/export";

const GRAVITY = 9.80665;

function pdInertia(ixx = 0.02, iyy = 0.021, izz = 0.035, ixy = 0.001, ixz = -0.0004, iyz = 0.0007): Mat3 {
  return [
    [ixx, ixy, ixz],
    [ixy, iyy, iyz],
    [ixz, iyz, izz],
  ];
}

function validDesign(overrides: Partial<ExportDesign> = {}): ExportDesign {
  return {
    massKg: 1.4,
    cg: { x: 0.01, y: 0.02, z: 0.03 },
    inertiaCg: pdInertia(),
    layout: "quadrotor",
    frame: "flu",
    units: { length: "m", mass: "kg", inertia: "kg*m^2" },
    maxThrustPerMotorN: 8.5,
    rotors: [
      { name: "motor1", position: { x: 0.17, y: 0.17, z: 0.04 }, spin: 1 },
      { name: "motor2", position: { x: -0.17, y: 0.17, z: 0.04 }, spin: -1 },
      { name: "motor3", position: { x: -0.17, y: -0.17, z: 0.04 }, spin: 1 },
      { name: "motor4", position: { x: 0.17, y: -0.17, z: 0.04 }, spin: -1 },
    ],
    ...overrides,
  };
}

function sdfNumber(xml: string, tag: string): number {
  const match = new RegExp(`<${tag}>([^<]+)</${tag}>`).exec(xml);
  if (!match) throw new Error(`missing <${tag}>`);
  return Number(match[1]);
}

function sdfPose(xml: string, after: string): Vec3 {
  const idx = xml.indexOf(after);
  if (idx < 0) throw new Error(`missing marker ${after}`);
  const match = /<pose>([^<]+)<\/pose>/.exec(xml.slice(idx));
  if (!match) throw new Error(`missing pose after ${after}`);
  const [x, y, z] = match[1]!.trim().split(/\s+/).map(Number);
  return { x: x!, y: y!, z: z! };
}

describe("export unit conversions", () => {
  it("converts length, mass, and inertia into SI metres, kilograms, and kg*m^2", () => {
    expect(convertLengthToM(170, "mm")).toBeCloseTo(0.17, 12);
    expect(convertLengthToM(17, "cm")).toBeCloseTo(0.17, 12);
    expect(convertLengthToM(0.17, "m")).toBeCloseTo(0.17, 12);
    expect(convertLengthToM(6.692913385826772, "in")).toBeCloseTo(0.17, 9);
    expect(convertMassToKg(1400, "g")).toBeCloseTo(1.4, 12);
    expect(convertMassToKg(1.4, "kg")).toBeCloseTo(1.4, 12);
    expect(convertInertiaToKgM2(20000, "kg*mm^2")).toBeCloseTo(0.02, 12);
    expect(convertInertiaToKgM2(2e7, "g*mm^2")).toBeCloseTo(0.02, 12);
    expect(convertInertiaToKgM2(0.02, "kg*m^2")).toBeCloseTo(0.02, 12);
  });

  it("exports millimetre / gram design inputs as SI Gazebo and ArduPilot values", () => {
    const result = exportHandoff({
      format: "all",
      design: validDesign({
        massKg: 1400,
        cg: { x: 10, y: 20, z: 30 },
        inertiaCg: pdInertia(20000, 21000, 35000, 1000, -400, 700),
        units: { length: "mm", mass: "g", inertia: "kg*mm^2" },
        rotors: [
          { name: "motor1", position: { x: 170, y: 170, z: 40 }, spin: 1 },
          { name: "motor2", position: { x: -170, y: 170, z: 40 }, spin: -1 },
          { name: "motor3", position: { x: -170, y: -170, z: 40 }, spin: 1 },
          { name: "motor4", position: { x: 170, y: -170, z: 40 }, spin: -1 },
        ],
      }),
    });
    expect(result.ok).toBe(true);
    expect(result.validation_status).toBe("pass");
    expect(sdfNumber(result.gazebo!.sdf, "mass")).toBeCloseTo(1.4, 9);
    expect(sdfNumber(result.gazebo!.sdf, "ixx")).toBeCloseTo(0.02, 9);
    const cg = sdfPose(result.gazebo!.sdf, "<inertial>");
    expect(cg.x).toBeCloseTo(0.01, 9);
    expect(cg.y).toBeCloseTo(0.02, 9);
    expect(cg.z).toBeCloseTo(0.03, 9);
    expect(result.ardupilot!.metadata.mass_kg).toBeCloseTo(1.4, 9);
    expect(result.ardupilot!.metadata.inertia_kg_m2.ixx).toBeCloseTo(0.02, 9);
  });
});

describe("export coordinate-frame sign conventions", () => {
  it("maps FLU/ENU points and tensors onto FRD/NED by flipping Y and Z", () => {
    const flu: Vec3 = { x: 0.17, y: 0.11, z: 0.04 };
    const frd = fluToFrdPoint(flu);
    expect(frd).toEqual({ x: 0.17, y: -0.11, z: -0.04 });
    const tensor = fluToFrdTensor(pdInertia(0.02, 0.021, 0.035, 0.001, -0.0004, 0.0007));
    expect(tensor[0][0]).toBeCloseTo(0.02, 12);
    expect(tensor[1][1]).toBeCloseTo(0.021, 12);
    expect(tensor[2][2]).toBeCloseTo(0.035, 12);
    expect(tensor[0][1]).toBeCloseTo(-0.001, 12);
    expect(tensor[0][2]).toBeCloseTo(0.0004, 12);
    expect(tensor[1][2]).toBeCloseTo(0.0007, 12);
  });

  it("emits Gazebo SDF in FLU/ENU and ArduPilot metadata in FRD/NED", () => {
    const result = exportHandoff({ format: "all", design: validDesign() });
    expect(result.ok).toBe(true);
    expect(result.gazebo!.sdf).toMatch(/FLU/);
    expect(result.gazebo!.sdf).toMatch(/ENU/);
    expect(result.ardupilot!.param).toMatch(/FRD/);
    expect(result.ardupilot!.param).toMatch(/NED/);
    expect(result.coordinate_frames.gazebo_body).toBe("FLU");
    expect(result.coordinate_frames.gazebo_world).toBe("ENU");
    expect(result.coordinate_frames.ardupilot_body).toBe("FRD");
    expect(result.coordinate_frames.ardupilot_nav).toBe("NED");

    const gazeboCg = sdfPose(result.gazebo!.sdf, "<inertial>");
    expect(gazeboCg).toEqual({ x: 0.01, y: 0.02, z: 0.03 });
    expect(result.ardupilot!.metadata.cg_frd_m).toEqual({ x: 0.01, y: -0.02, z: -0.03 });

    const motor1Gazebo = sdfPose(result.gazebo!.sdf, 'link name="motor1"');
    expect(motor1Gazebo.y).toBeCloseTo(0.17, 9);
    expect(motor1Gazebo.z).toBeCloseTo(0.04, 9);
    const motor1Frd = result.ardupilot!.metadata.rotors_frd.find((rotor) => rotor.name === "motor1");
    expect(motor1Frd?.position.y).toBeCloseTo(-0.17, 9);
    expect(motor1Frd?.position.z).toBeCloseTo(-0.04, 9);

    expect(sdfNumber(result.gazebo!.sdf, "ixy")).toBeCloseTo(0.001, 9);
    expect(sdfNumber(result.gazebo!.sdf, "ixz")).toBeCloseTo(-0.0004, 9);
    expect(result.ardupilot!.metadata.inertia_frd.ixy).toBeCloseTo(-0.001, 9);
    expect(result.ardupilot!.metadata.inertia_frd.ixz).toBeCloseTo(0.0004, 9);
  });

  it("treats CAD z-up analysis as FLU and converts y-up-equivalent FRD inputs back to FLU for SDF", () => {
    const cad = fakeCad();
    const fromCad = exportHandoff({ format: "gazebo-sdf", analysis: cad });
    expect(fromCad.ok).toBe(true);
    const cadCg = sdfPose(fromCad.gazebo!.sdf, "<inertial>");
    expect(cadCg.y).toBeCloseTo(cad.assembly.centroid.y, 9);
    expect(cadCg.z).toBeCloseTo(cad.assembly.centroid.z, 9);

    const fromFrd = exportHandoff({
      format: "gazebo-sdf",
      design: validDesign({
        frame: "frd",
        cg: { x: 0.01, y: -0.02, z: -0.03 },
        rotors: [
          { name: "motor1", position: { x: 0.17, y: -0.17, z: -0.04 }, spin: 1 },
          { name: "motor2", position: { x: -0.17, y: -0.17, z: -0.04 }, spin: -1 },
          { name: "motor3", position: { x: -0.17, y: 0.17, z: -0.04 }, spin: 1 },
          { name: "motor4", position: { x: 0.17, y: 0.17, z: -0.04 }, spin: -1 },
        ],
      }),
    });
    expect(fromFrd.ok).toBe(true);
    const cg = sdfPose(fromFrd.gazebo!.sdf, "<inertial>");
    expect(cg).toEqual({ x: 0.01, y: 0.02, z: 0.03 });
    expect(sdfPose(fromFrd.gazebo!.sdf, 'link name="motor1"').y).toBeCloseTo(0.17, 9);
  });
});

describe("positive-definite inertia validation", () => {
  it("accepts a symmetric positive-definite tensor and rejects non-physical tensors", () => {
    expect(isPositiveDefiniteInertia(pdInertia())).toBe(true);
    expect(isPositiveDefiniteInertia(pdInertia(0.02, 0.02, 0.02, 0, 0, 0))).toBe(true);
    expect(isPositiveDefiniteInertia(pdInertia(-0.02, 0.02, 0.02, 0, 0, 0))).toBe(false);
    expect(isPositiveDefiniteInertia(pdInertia(0.02, 0.02, 0.02, 0.03, 0, 0))).toBe(false);
    expect(
      isPositiveDefiniteInertia([
        [0.02, 0.001, 0],
        [0.002, 0.02, 0],
        [0, 0, 0.03],
      ]),
    ).toBe(false);
    expect(isPositiveDefiniteInertia(pdInertia(0, 0.02, 0.03, 0, 0, 0))).toBe(false);
  });

  it("refuses export when inertia is not positive definite", () => {
    const result = exportHandoff({
      format: "all",
      design: validDesign({ inertiaCg: pdInertia(0.02, 0.02, 0.02, 0.05, 0, 0) }),
    });
    expect(result.ok).toBe(false);
    expect(result.validation_status).toBe("fail");
    expect(result.errors.join(" ")).toMatch(/positive[- ]definite/i);
    expect(result.ardupilot).toBeUndefined();
    expect(result.gazebo).toBeUndefined();
  });
});

describe("invalid physical inputs", () => {
  it("refuses missing or non-physical mass, CG, inertia, and rotor layout", () => {
    const missingMass = exportHandoff({ format: "all", design: validDesign({ massKg: undefined }) });
    expect(missingMass.validation_status).toBe("fail");
    expect(missingMass.errors.join(" ")).toMatch(/mass/i);

    const negativeMass = exportHandoff({ format: "all", design: validDesign({ massKg: -1.2 }) });
    expect(negativeMass.ok).toBe(false);
    expect(negativeMass.validation_status).toBe("fail");
    expect(negativeMass.errors.join(" ")).toMatch(/mass/i);

    const missingCg = exportHandoff({ format: "all", design: validDesign({ cg: undefined }) });
    expect(missingCg.validation_status).toBe("fail");
    expect(missingCg.errors.join(" ")).toMatch(/CG|centroid/i);

    const missingInertia = exportHandoff({ format: "all", design: validDesign({ inertiaCg: undefined }) });
    expect(missingInertia.validation_status).toBe("fail");
    expect(missingInertia.errors.join(" ")).toMatch(/inertia/i);

    const missingRotors = exportHandoff({ format: "all", design: validDesign({ rotors: [] }) });
    expect(missingRotors.validation_status).toBe("fail");
    expect(missingRotors.errors.join(" ")).toMatch(/rotor/i);

    const nanCg = exportHandoff({
      format: "all",
      design: validDesign({ cg: { x: Number.NaN, y: 0, z: 0 } }),
    });
    expect(nanCg.validation_status).toBe("fail");
  });
});

describe("deterministic export formatting", () => {
  it("emits identical ArduPilot and Gazebo text for identical inputs", () => {
    const a = exportHandoff({ format: "all", design: validDesign() });
    const b = exportHandoff({ format: "all", design: validDesign() });
    expect(a.ok).toBe(true);
    expect(a.ardupilot!.param).toBe(b.ardupilot!.param);
    expect(JSON.stringify(a.ardupilot!.metadata)).toBe(JSON.stringify(b.ardupilot!.metadata));
    expect(a.gazebo!.sdf).toBe(b.gazebo!.sdf);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("labels outputs as pre-SITL starting baselines and includes REVIEW BEFORE FLIGHT headers", () => {
    const result = exportHandoff({ format: "all", design: validDesign() });
    expect(result.baseline_label).toMatch(/pre-SITL starting baseline/i);
    expect(result.ardupilot!.param).toMatch(/REVIEW BEFORE FLIGHT/);
    expect(result.ardupilot!.param).toMatch(/pre-SITL starting baseline/i);
    expect(result.gazebo!.sdf).toMatch(/REVIEW BEFORE FLIGHT/);
    expect(result.gazebo!.sdf).toMatch(/pre-SITL starting baseline/i);
    expect(result.ardupilot!.param).toMatch(/^FRAME_CLASS,1$/m);
    expect(result.ardupilot!.param).toMatch(/^FRAME_TYPE,1$/m);
    expect(result.ardupilot!.param).toMatch(/^MOT_THST_HOVER,/m);
    expect(result.ardupilot!.param).toMatch(/^BATT_CAPACITY,/m);
    expect(result.ardupilot!.param).toMatch(/^FS_THR_ENABLE,/m);
    expect(result.gazebo!.sdf).toContain("<inertial>");
    expect(result.gazebo!.sdf).toContain("<mass>");
    expect(result.gazebo!.sdf).toContain("<ixx>");
    expect(result.gazebo!.sdf).toContain("<iyy>");
    expect(result.gazebo!.sdf).toContain("<izz>");
    expect(result.gazebo!.sdf).toContain("<ixy>");
    expect(result.gazebo!.sdf).toContain("<ixz>");
    expect(result.gazebo!.sdf).toContain("<iyz>");
    expect(result.gazebo!.units).toEqual({ mass: "kg", length: "m", inertia: "kg*m^2" });
    expect(result.gazebo!.sdf).toMatch(/kg\*m\^2|kg·m²/);
    const hover = (1.4 * GRAVITY) / (4 * 8.5);
    expect(result.ardupilot!.metadata.hover_throttle_estimate).toBeCloseTo(hover, 6);
  });
});

describe("CAD analysis export and CLI/MCP interface", () => {
  it("exports a validated CAD analysis result", async () => {
    const stl = encodeAsciiStl(quadMeshes());
    const cad = await analyzeCadBuffer(new TextEncoder().encode(stl), "quad.stl", {
      units: "m",
      spec: { totalMassKg: 1.4, maxThrustPerMotorN: 8.5, propDiameterM: 0.254 },
    });
    expect(cad.ok).toBe(true);
    if (!cad.ok) return;
    const result = exportHandoff({ format: "all", analysis: cad });
    expect(result.ok).toBe(true);
    expect(["pass", "warn"]).toContain(result.validation_status);
    expect(result.ardupilot!.metadata.mass_kg).toBeCloseTo(1.4, 6);
    expect(result.gazebo!.sdf).toContain('link name="motor1"');
    expect(result.source).toBe("quad.stl");
  });

  it("parses export CLI flags and writes deterministic artifacts", async () => {
    const parsed = parseArgs([
      "export",
      "--design",
      "design.json",
      "--format",
      "all",
      "--out",
      "out-dir",
    ]);
    expect(parsed.command).toBe("export");
    expect(parsed.flags.designPath).toBe("design.json");
    expect(parsed.flags.format).toBe("all");
    expect(parsed.flags.outDir).toBe("out-dir");

    const dir = mkdtempSync(join(tmpdir(), "cp-export-"));
    const designPath = join(dir, "design.json");
    writeFileSync(designPath, JSON.stringify(validDesign(), null, 2));
    const outDir = join(dir, "handoff");
    const result = await runExport({ designPath, format: "all", outDir });
    expect(result.ok).toBe(true);
    const param = readFileSync(join(outDir, "ardupilot.param"), "utf8");
    const sdf = readFileSync(join(outDir, "gazebo.sdf"), "utf8");
    const meta = JSON.parse(readFileSync(join(outDir, "ardupilot.json"), "utf8")) as { mass_kg: number };
    expect(param).toBe(result.ardupilot!.param);
    expect(sdf).toBe(result.gazebo!.sdf);
    expect(meta.mass_kg).toBeCloseTo(1.4, 9);
  });

  it("exposes the MCP export tool and refuses invalid designs", async () => {
    expect(MCP_TOOLS.some((tool) => tool.name === "export_handoff")).toBe(true);
    const ok = await callMcpTool("export_handoff", { format: "ardupilot-params", design: validDesign() });
    expect((ok as { ok: boolean; validation_status: string }).ok).toBe(true);
    expect((ok as { ardupilot: { param: string } }).ardupilot.param).toMatch(/REVIEW BEFORE FLIGHT/);
    const bad = await callMcpTool("export_handoff", {
      format: "gazebo-sdf",
      design: validDesign({ massKg: -0.2 }),
    });
    expect((bad as { ok: boolean; validation_status: string }).validation_status).toBe("fail");
  });
});

describe("audit regressions for export handoff", () => {
  it("rejects unknown units and frames, and normalizes valid casing", () => {
    const badMass = exportHandoff({
      format: "all",
      design: validDesign({ units: { length: "m", mass: "lb" as never, inertia: "kg*m^2" } }),
    });
    expect(badMass.ok).toBe(false);
    expect(badMass.validation_status).toBe("fail");
    expect(badMass.errors.join(" ")).toMatch(/mass unit/i);

    const badFrame = exportHandoff({
      format: "gazebo-sdf",
      design: validDesign({ frame: "NEDISH" as never }),
    });
    expect(badFrame.ok).toBe(false);
    expect(badFrame.errors.join(" ")).toMatch(/coordinate frame/i);

    const upperMm = exportHandoff({
      format: "gazebo-sdf",
      design: validDesign({
        cg: { x: 10, y: 20, z: 30 },
        units: { length: "MM" as never, mass: "kg", inertia: "kg*m^2" },
        rotors: [
          { name: "motor1", position: { x: 170, y: 170, z: 40 }, spin: 1 },
          { name: "motor2", position: { x: -170, y: 170, z: 40 }, spin: -1 },
          { name: "motor3", position: { x: -170, y: -170, z: 40 }, spin: 1 },
          { name: "motor4", position: { x: 170, y: -170, z: 40 }, spin: -1 },
        ],
      }),
    });
    expect(upperMm.ok).toBe(true);
    expect(sdfPose(upperMm.gazebo!.sdf, "<inertial>").y).toBeCloseTo(0.02, 9);

    const upperFrd = exportHandoff({
      format: "all",
      design: validDesign({
        frame: "FRD" as never,
        cg: { x: 0.01, y: -0.02, z: -0.03 },
        rotors: [
          { name: "motor1", position: { x: 0.17, y: -0.17, z: -0.04 }, spin: 1 },
          { name: "motor2", position: { x: -0.17, y: -0.17, z: -0.04 }, spin: -1 },
          { name: "motor3", position: { x: -0.17, y: 0.17, z: -0.04 }, spin: 1 },
          { name: "motor4", position: { x: 0.17, y: 0.17, z: -0.04 }, spin: -1 },
        ],
      }),
    });
    expect(upperFrd.ok).toBe(true);
    expect(sdfPose(upperFrd.gazebo!.sdf, "<inertial>")).toEqual({ x: 0.01, y: 0.02, z: 0.03 });
    expect(upperFrd.ardupilot!.metadata.cg_frd_m).toEqual({ x: 0.01, y: -0.02, z: -0.03 });
  });

  it("refuses an underpowered aircraft that cannot hover", () => {
    const result = exportHandoff({
      format: "all",
      design: validDesign({ massKg: 20, maxThrustPerMotorN: 8.5 }),
    });
    expect(result.ok).toBe(false);
    expect(result.validation_status).toBe("fail");
    expect(result.errors.join(" ")).toMatch(/cannot hover/i);
    expect(result.ardupilot).toBeUndefined();
  });

  it("sanitizes -- in SDF XML comments so xmllint accepts the snippet", () => {
    const result = exportHandoff({
      format: "gazebo-sdf",
      design: validDesign({ source: "rev--A --> <x>" }),
    });
    expect(result.ok).toBe(true);
    expect(result.gazebo!.sdf).not.toMatch(/<!--[^>]*--[^>]*-->/);
    const dir = mkdtempSync(join(tmpdir(), "cp-sdf-"));
    const path = join(dir, "gazebo.sdf");
    writeFileSync(path, result.gazebo!.sdf);
    execFileSync("xmllint", ["--noout", path]);
  });

  it("returns structured JSON for non-numeric thrust instead of throwing", async () => {
    const result = exportHandoff({
      format: "all",
      design: validDesign({ maxThrustPerMotorN: "abc" as never }),
    });
    expect(result.ok).toBe(false);
    expect(result.validation_status).toBe("fail");
    expect(result.errors.join(" ")).toMatch(/maxThrustPerMotorN/);

    const dir = mkdtempSync(join(tmpdir(), "cp-thrust-"));
    const designPath = join(dir, "design.json");
    writeFileSync(designPath, JSON.stringify({ ...validDesign(), maxThrustPerMotorN: "abc" }));
    const cli = await runExport({ designPath, format: "all" });
    expect(cli.ok).toBe(false);
    expect(cli.validation_status).toBe("fail");
    expect(cli.errors.join(" ")).toMatch(/maxThrustPerMotorN/);
  });

  it("maps cw/ccw spin to distinct signs and rejects invalid spin or rotor counts", () => {
    const spun = exportHandoff({
      format: "all",
      design: validDesign({
        rotors: [
          { name: "motor1", position: { x: 0.17, y: 0.17, z: 0.04 }, spin: "ccw" },
          { name: "motor2", position: { x: -0.17, y: 0.17, z: 0.04 }, spin: "cw" },
          { name: "motor3", position: { x: -0.17, y: -0.17, z: 0.04 }, spin: "ccw" },
          { name: "motor4", position: { x: 0.17, y: -0.17, z: 0.04 }, spin: "cw" },
        ],
      }),
    });
    expect(spun.ok).toBe(true);
    expect(spun.ardupilot!.metadata.rotors_frd.map((rotor) => rotor.spin)).toEqual([1, -1, 1, -1]);
    expect(spun.gazebo!.sdf).toMatch(/spin 1 \(ccw/);
    expect(spun.gazebo!.sdf).toMatch(/spin -1 \(cw/);

    const invalid = exportHandoff({
      format: "all",
      design: validDesign({
        rotors: [
          { name: "motor1", position: { x: 0.17, y: 0.17, z: 0.04 }, spin: "clockwise" },
          { name: "motor2", position: { x: -0.17, y: 0.17, z: 0.04 }, spin: -1 },
          { name: "motor3", position: { x: -0.17, y: -0.17, z: 0.04 }, spin: 1 },
          { name: "motor4", position: { x: 0.17, y: -0.17, z: 0.04 }, spin: -1 },
        ],
      }),
    });
    expect(invalid.validation_status).toBe("fail");
    expect(invalid.errors.join(" ")).toMatch(/spin/i);

    const mismatch = exportHandoff({
      format: "all",
      design: validDesign({
        layout: "quadrotor",
        rotors: [
          { name: "motor1", position: { x: 0.17, y: 0.17, z: 0.04 }, spin: 1 },
          { name: "motor2", position: { x: -0.17, y: 0.17, z: 0.04 }, spin: -1 },
          { name: "motor3", position: { x: -0.17, y: -0.17, z: 0.04 }, spin: 1 },
        ],
      }),
    });
    expect(mismatch.validation_status).toBe("fail");
    expect(mismatch.errors.join(" ")).toMatch(/FRAME_CLASS|rotor count/i);
  });

  it("accepts small-drone 1e-5 kg*m^2 inertias and still rejects non-PD tensors", () => {
    const small = pdInertia(1e-5, 1e-5, 2e-5, 0, 0, 0);
    expect(isPositiveDefiniteInertia(small)).toBe(true);
    const result = exportHandoff({
      format: "all",
      design: validDesign({ inertiaCg: small }),
    });
    expect(result.ok).toBe(true);
    expect(isPositiveDefiniteInertia(pdInertia(-1e-5, 1e-5, 2e-5, 0, 0, 0))).toBe(false);
  });

  it("documents export_handoff with Call/Returns phrasing and honors outDir for design input", async () => {
    const tool = MCP_TOOLS.find((entry) => entry.name === "export_handoff");
    expect(tool?.description).toMatch(/Call/);
    expect(tool?.description).toMatch(/Returns/);
    const designSchema = (tool?.inputSchema.properties as { design?: { properties?: Record<string, unknown> } }).design;
    expect(designSchema?.properties?.massKg).toBeTruthy();
    expect(designSchema?.properties?.cg).toBeTruthy();
    expect(designSchema?.properties?.inertiaCg).toBeTruthy();
    expect(designSchema?.properties?.rotors).toBeTruthy();

    const dir = mkdtempSync(join(tmpdir(), "cp-mcp-export-"));
    const result = await callMcpTool("export_handoff", {
      format: "all",
      design: validDesign(),
      outDir: dir,
    });
    expect((result as { ok: boolean }).ok).toBe(true);
    expect(readFileSync(join(dir, "ardupilot.param"), "utf8")).toMatch(/REVIEW BEFORE FLIGHT/);
    expect(readFileSync(join(dir, "gazebo.sdf"), "utf8")).toContain("<inertial>");
  });
});

function fakeCad(): CadAnalysis {
  return {
    ok: true,
    source: "fake.stl",
    format: "stl",
    unitsDetected: "m",
    unitsSource: "explicit",
    outputUnits: { length: "m", mass: "kg", inertia: "kg·m²" },
    unitsNote: "SI",
    frame: "z-up",
    layout: "quadrotor",
    layoutEvidence: ["test"],
    parts: [],
    assembly: {
      massKg: 1.4,
      volumeM3: 0.001,
      centroid: { x: 0.01, y: 0.02, z: 0.03 },
      inertiaCg: pdInertia(),
      boundingBox: { min: { x: -0.2, y: -0.2, z: -0.05 }, max: { x: 0.2, y: 0.2, z: 0.05 } },
      uniformDensity: false,
      densityKgM3: 1400,
    },
    rotors: [
      { name: "motor1", position: { x: 0.17, y: 0.17, z: 0.04 }, spin: 1 },
      { name: "motor2", position: { x: -0.17, y: 0.17, z: 0.04 }, spin: -1 },
      { name: "motor3", position: { x: -0.17, y: -0.17, z: 0.04 }, spin: 1 },
      { name: "motor4", position: { x: 0.17, y: -0.17, z: 0.04 }, spin: -1 },
    ],
    propulsion: {
      maxThrustPerMotorN: 8.5,
      propDiameterM: 0.254,
      propDiameterSource: "spec",
      escTauS: 0.03,
      pusherMaxThrustN: 12,
      wingCLMax: 1.2,
    },
    warnings: [],
    unmatchedPartMassKeys: [],
  };
}
