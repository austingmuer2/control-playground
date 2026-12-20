import { analyzeClearance } from "./clearance";
import { classifyPartRole, detectLayout, extractRotors } from "./layout";
import { assignMasses } from "./mass";
import { storeCadMeshes } from "./meshStore";
import { analyzeStability } from "./stability";
import {
  computeMassProperties,
  inertiaAboutAssemblyCg,
  mergeBoundingBoxes,
  meshBoundingBox,
  meshHorizontalDiameterM,
  scaleMesh,
  transformYUpToZUp,
  triangleCount,
} from "./mesh";
import { unitScaleToMeters } from "./math";
import { parseGlb } from "./glb";
import { iptError } from "./ipt";
import { parseObj } from "./obj";
import { parseStep } from "./step";
import { parseStl } from "./stl";
import { defaultFrame, detectUnits } from "./units";
import type {
  CadAnalysis,
  CadAnalyzeOptions,
  CadAnalyzeResult,
  CadError,
  CadPart,
  LengthUnit,
  TriangleMesh,
  Vec3,
} from "./types";

export async function analyzeCadBuffer(
  buffer: Uint8Array,
  filename: string,
  options: CadAnalyzeOptions = {},
): Promise<CadAnalyzeResult> {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".ipt")) return iptError(filename);

  try {
    let meshes: TriangleMesh[];
    let format: CadAnalysis["format"];
    let unitsDetected: LengthUnit;
    let unitsSource: CadAnalysis["unitsSource"];

    const stepUnitsWarning =
      (lower.endsWith(".step") || lower.endsWith(".stp")) && options.units && options.units !== "mm"
        ? `STEP --units ${options.units} was ignored; occt-import-js already normalizes STEP geometry to millimetres, then the analyzer converts mm→m.`
        : null;

    if (lower.endsWith(".step") || lower.endsWith(".stp")) {
      meshes = await parseStep(buffer);
      format = "step";
      unitsDetected = "mm";
      unitsSource = "step-occt-mm";
    } else if (lower.endsWith(".stl")) {
      meshes = parseStl(buffer, stripExt(filename));
      format = "stl";
      const detected = detectUnits(meshes, options.units);
      unitsDetected = detected.units;
      unitsSource = detected.source;
    } else if (lower.endsWith(".obj")) {
      meshes = parseObj(new TextDecoder().decode(buffer), stripExt(filename));
      format = "obj";
      const detected = detectUnits(meshes, options.units);
      unitsDetected = detected.units;
      unitsSource = detected.source;
    } else if (lower.endsWith(".glb")) {
      meshes = parseGlb(buffer);
      format = "glb";
      const detected = detectUnits(meshes, options.units);
      unitsDetected = detected.units;
      unitsSource = detected.source;
    } else {
      return {
        ok: false,
        code: "UNSUPPORTED_FORMAT",
        error: `Unsupported CAD format for ${filename}. Use .step, .stp, .stl, .obj, or .glb.`,
      };
    }

    if (meshes.length === 0) {
      return { ok: false, code: "EMPTY_MESH", error: "No solids were found in the CAD file." };
    }

    const frame = defaultFrame(options.frame);
    const scale = unitScaleToMeters(unitsDetected);
    meshes = meshes.map((mesh) => scaleMesh(mesh, scale));
    if (frame === "y-up") {
      meshes = meshes.map(transformYUpToZUp);
    }

    const rawParts: CadPart[] = meshes.map((mesh) => {
      const props = computeMassProperties(mesh, 1);
      return {
        name: mesh.name,
        role: classifyPartRole(mesh.name),
        triangleCount: triangleCount(mesh),
        boundingBox: meshBoundingBox(mesh),
        surfaceAreaM2: props.surfaceAreaM2,
        signedVolumeM3: props.signedVolumeM3,
        volumeM3: props.volumeM3,
        centroid: props.centroid,
        inertiaCg: props.inertiaCg,
        massKg: 0,
        horizontalDiameterM: meshHorizontalDiameterM(mesh),
      };
    });

    const assigned = assignMasses(rawParts, options.spec);
    if (options.spec?.partMasses && assigned.totalMassKg <= 0) {
      return {
        ok: false,
        code: "PARSE_FAILED",
        error: `partMasses produced totalMassKg=${assigned.totalMassKg}. Unmatched keys: ${assigned.unmatchedPartMassKeys.join(", ") || "(none)"}.`,
      };
    }
    const parts = assigned.parts.map((part) => {
      const density = part.volumeM3 > 1e-18 ? part.massKg / part.volumeM3 : 0;
      return {
        ...part,
        inertiaCg: scaleInertia(part.inertiaCg, density),
      };
    });

    const massKg = parts.reduce((sum, part) => sum + part.massKg, 0) || assigned.totalMassKg;
    const volumeM3 = parts.reduce((sum, part) => sum + part.volumeM3, 0);
    const centroid = weightedCentroid(parts, massKg);
    const inertiaCg = inertiaAboutAssemblyCg(parts, centroid);
    const layout = detectLayout(parts);
    const rotors = extractRotors(parts, centroid);

    const analysis: CadAnalysis = {
      ok: true,
      source: filename,
      format,
      unitsDetected,
      unitsSource,
      outputUnits: { length: "m", mass: "kg", inertia: "kg·m²" },
      unitsNote:
        "unitsDetected is the source CAD length unit. All reported geometry, centroids, volumes, and inertia tensors are SI (metres, kg, kg·m²).",
      frame: "z-up",
      layout: layout.layout,
      layoutEvidence: layout.evidence,
      parts,
      assembly: {
        massKg,
        volumeM3,
        centroid,
        inertiaCg,
        boundingBox: mergeBoundingBoxes(parts.map((part) => part.boundingBox)),
        uniformDensity: assigned.uniformDensity,
        densityKgM3: assigned.densityKgM3,
      },
      rotors,
      propulsion: assigned.propulsion,
      warnings: [
        ...(stepUnitsWarning ? [stepUnitsWarning] : []),
        ...assigned.warnings,
      ],
      unmatchedPartMassKeys: assigned.unmatchedPartMassKeys,
      payloadPartNames: options.spec?.payloadPartNames ?? [],
    };
    storeCadMeshes(analysis, meshes);
    analysis.stability = analyzeStability(analysis, options.spec);
    analysis.clearance = analyzeClearance(analysis, meshes);
    return analysis;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const result: CadError = { ok: false, code: "PARSE_FAILED", error: message };
    return result;
  }
}

export async function analyzeCadFile(
  readFile: (path: string) => Promise<Uint8Array>,
  path: string,
  options: CadAnalyzeOptions = {},
): Promise<CadAnalyzeResult> {
  try {
    const buffer = await readFile(path);
    return analyzeCadBuffer(buffer, path, options);
  } catch {
    return { ok: false, code: "FILE_NOT_FOUND", error: `Could not read CAD file: ${path}` };
  }
}

function stripExt(filename: string): string {
  return filename.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "") || "solid";
}

function weightedCentroid(parts: CadPart[], massKg: number): Vec3 {
  if (massKg <= 1e-12) {
    const volume = parts.reduce((sum, part) => sum + part.volumeM3, 0);
    if (volume <= 1e-18) return { x: 0, y: 0, z: 0 };
    return {
      x: parts.reduce((sum, part) => sum + part.centroid.x * part.volumeM3, 0) / volume,
      y: parts.reduce((sum, part) => sum + part.centroid.y * part.volumeM3, 0) / volume,
      z: parts.reduce((sum, part) => sum + part.centroid.z * part.volumeM3, 0) / volume,
    };
  }
  return {
    x: parts.reduce((sum, part) => sum + part.centroid.x * part.massKg, 0) / massKg,
    y: parts.reduce((sum, part) => sum + part.centroid.y * part.massKg, 0) / massKg,
    z: parts.reduce((sum, part) => sum + part.centroid.z * part.massKg, 0) / massKg,
  };
}

function scaleInertia(inertia: CadPart["inertiaCg"], density: number): CadPart["inertiaCg"] {
  return [
    [inertia[0][0] * density, inertia[0][1] * density, inertia[0][2] * density],
    [inertia[1][0] * density, inertia[1][1] * density, inertia[1][2] * density],
    [inertia[2][0] * density, inertia[2][1] * density, inertia[2][2] * density],
  ];
}
