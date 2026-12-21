import type { AircraftLayout, CadAnalysis, Mat3, RotorStation, Vec3 } from "../cad/types";
import { parseExportFrame, toFluPoint, toFluTensor } from "./frames";
import type { ExportDesign, ExportFrame, ExportInput, NormalizedDesign } from "./types";
import {
  convertInertiaToKgM2,
  convertLengthToM,
  convertMassToKg,
  parseInertiaUnit,
  parseLengthUnit,
  parseMassUnit,
} from "./units";
import { isFiniteNumber, isFiniteVec3, parseRotorSpin } from "./validate";

export interface NormalizeOutcome {
  design: NormalizedDesign | null;
  errors: string[];
  warnings: string[];
  sourceFrame: ExportFrame | "unknown";
  source: string;
}

const LAYOUTS: AircraftLayout[] = [
  "quadrotor",
  "hexrotor",
  "octorotor",
  "quadplane_vtol",
  "tailsitter_vtol",
  "fixed-wing",
  "unknown",
];

export function normalizeExportInput(input: ExportInput): NormalizeOutcome {
  if (input.design) return normalizeDesign(asDesign(input.design));
  if (input.analysis) return normalizeAnalysis(input.analysis);
  return {
    design: null,
    errors: ["Export requires a design config or an analyzed CAD result."],
    warnings: [],
    sourceFrame: "unknown",
    source: "unknown",
  };
}

export function hoverThrustFraction(massKg: number, rotorCount: number, maxThrustPerMotorN: number): number {
  return (massKg * 9.80665) / (rotorCount * maxThrustPerMotorN);
}

function normalizeDesign(raw: Record<string, unknown>): NormalizeOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  const source = typeof raw.source === "string" && raw.source.length > 0 ? raw.source : "design-config";
  const units = parseUnits(raw.units, errors);
  const frame = parseExportFrame(raw.frame);
  if (!frame) {
    errors.push(`Unknown coordinate frame "${String(raw.frame)}". Use flu, enu, frd, ned, z-up, or y-up.`);
  }

  const massKg = convertOptionalMass(raw.massKg, units?.mass ?? "kg", errors);
  const cg = convertOptionalPoint(raw.cg, units?.length ?? "m", "CG", errors);
  const inertia = convertOptionalInertia(raw.inertiaCg, units?.inertia ?? "kg*m^2", errors);
  const rotors = convertRotors(raw.rotors, units?.length ?? "m", errors);
  const layout = parseLayout(raw.layout, rotors?.length ?? 0, errors);
  const maxThrustPerMotorN = parseOptionalPositive(raw.maxThrustPerMotorN, "maxThrustPerMotorN", errors);
  const propDiameterM = parseOptionalPositive(raw.propDiameterM, "propDiameterM", errors);

  if (massKg !== null && cg && inertia && rotors && frame && units && layout) {
    return finish({
      massKg,
      cg,
      inertia,
      rotors,
      layout,
      frame,
      source,
      maxThrustPerMotorN,
      propDiameterM,
      errors,
      warnings,
    });
  }
  return { design: null, errors, warnings, sourceFrame: frame ?? "unknown", source };
}

function normalizeAnalysis(raw: CadAnalysis | Record<string, unknown>): NormalizeOutcome {
  if (!isCadAnalysis(raw)) {
    return {
      design: null,
      errors: ["Analyzed CAD result is missing ok:true mass-property fields."],
      warnings: [],
      sourceFrame: "unknown",
      source: "cad-analysis",
    };
  }
  const warnings = [...raw.warnings];
  if (raw.assembly.uniformDensity) {
    warnings.push("CAD mass used a uniform-density assumption; review exported inertia before SITL.");
  }
  const design: Record<string, unknown> = {
    massKg: raw.assembly.massKg,
    cg: raw.assembly.centroid,
    inertiaCg: raw.assembly.inertiaCg,
    rotors: raw.rotors,
    layout: raw.layout,
    frame: raw.frame,
    units: { length: "m", mass: "kg", inertia: "kg*m^2" },
    maxThrustPerMotorN: raw.propulsion.maxThrustPerMotorN,
    propDiameterM: raw.propulsion.propDiameterM,
    source: raw.source,
  };
  const outcome = normalizeDesign(design);
  outcome.warnings = [...warnings, ...outcome.warnings];
  return outcome;
}

function finish(args: {
  massKg: number;
  cg: Vec3;
  inertia: Mat3;
  rotors: RotorStation[];
  layout: AircraftLayout;
  frame: ExportFrame;
  source: string;
  maxThrustPerMotorN: number | null;
  propDiameterM: number | null;
  errors: string[];
  warnings: string[];
}): NormalizeOutcome {
  const { errors, warnings } = args;
  if (!(args.massKg > 0)) errors.push(`Mass must be positive; got ${args.massKg} kg.`);
  if (args.layout !== "fixed-wing" && args.rotors.length === 0) {
    errors.push("Rotor layout is missing; at least one rotor station is required.");
  }
  if (args.layout === "fixed-wing" && args.rotors.length === 0) {
    warnings.push("Fixed-wing layout has no lift rotors; Gazebo rotor poses are omitted.");
  }
  const expected = expectedRotorCount(args.layout);
  if (expected !== null && args.rotors.length !== expected) {
    errors.push(
      `Rotor count ${args.rotors.length} is inconsistent with layout ${args.layout} / FRAME_CLASS (expected ${expected}).`,
    );
  }
  if (args.maxThrustPerMotorN === null && !errors.some((error) => error.includes("maxThrustPerMotorN"))) {
    warnings.push("maxThrustPerMotorN missing; hover-throttle estimate omitted.");
  } else if (args.maxThrustPerMotorN !== null && args.rotors.length > 0) {
    const fraction = hoverThrustFraction(args.massKg, args.rotors.length, args.maxThrustPerMotorN);
    if (fraction >= 1) {
      errors.push(
        `Aircraft cannot hover: hover thrust fraction ${fraction.toFixed(6)} >= 1.0 (mass ${args.massKg} kg, ${args.rotors.length} rotors, ${args.maxThrustPerMotorN} N/motor).`,
      );
    }
  }
  if (errors.length > 0) {
    return { design: null, errors, warnings, sourceFrame: args.frame, source: args.source };
  }
  const cgFlu = toFluPoint(args.cg, args.frame);
  const inertiaFlu = toFluTensor(args.inertia, args.frame);
  const rotorsFlu = args.rotors.map((rotor) => ({
    name: rotor.name,
    position: toFluPoint(rotor.position, args.frame),
    spin: rotor.spin,
  }));
  return {
    design: {
      massKg: args.massKg,
      cgFlu,
      inertiaFlu,
      rotorsFlu,
      layout: args.layout,
      maxThrustPerMotorN: args.maxThrustPerMotorN,
      propDiameterM: args.propDiameterM,
      source: args.source,
      sourceFrame: args.frame,
      warnings,
    },
    errors,
    warnings,
    sourceFrame: args.frame,
    source: args.source,
  };
}

function parseUnits(
  value: unknown,
  errors: string[],
): { length: NonNullable<ReturnType<typeof parseLengthUnit>>; mass: NonNullable<ReturnType<typeof parseMassUnit>>; inertia: NonNullable<ReturnType<typeof parseInertiaUnit>> } | null {
  if (value === undefined) {
    return { length: "m", mass: "kg", inertia: "kg*m^2" };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    errors.push("units must be an object with length, mass, and/or inertia fields.");
    return null;
  }
  const record = value as Record<string, unknown>;
  const length = parseLengthUnit(record.length);
  const mass = parseMassUnit(record.mass);
  const inertia = parseInertiaUnit(record.inertia);
  if (!length) errors.push(`Unknown length unit "${String(record.length)}". Use mm, cm, m, or in.`);
  if (!mass) errors.push(`Unknown mass unit "${String(record.mass)}". Use kg or g.`);
  if (!inertia) errors.push(`Unknown inertia unit "${String(record.inertia)}". Use kg*m^2, kg*mm^2, g*mm^2, or kg*cm^2.`);
  if (!length || !mass || !inertia) return null;
  return { length, mass, inertia };
}

function convertOptionalMass(value: unknown, unit: "kg" | "g", errors: string[]): number | null {
  if (value === undefined) {
    errors.push("Mass is missing.");
    return null;
  }
  if (!isFiniteNumber(value)) {
    errors.push("Mass is not a finite number.");
    return null;
  }
  return convertMassToKg(value, unit);
}

function convertOptionalPoint(value: unknown, unit: "mm" | "cm" | "m" | "in", label: string, errors: string[]): Vec3 | null {
  if (!value) {
    errors.push(`${label} / centroid is missing.`);
    return null;
  }
  if (!isVec3Like(value) || !isFiniteVec3(value)) {
    errors.push(`${label} / centroid is not finite.`);
    return null;
  }
  return {
    x: convertLengthToM(value.x, unit),
    y: convertLengthToM(value.y, unit),
    z: convertLengthToM(value.z, unit),
  };
}

function convertOptionalInertia(
  value: unknown,
  unit: "kg*m^2" | "kg*mm^2" | "g*mm^2" | "kg*cm^2",
  errors: string[],
): Mat3 | null {
  if (!value) {
    errors.push("Inertia tensor is missing.");
    return null;
  }
  if (!isMat3Like(value)) {
    errors.push("Inertia tensor must be a 3x3 numeric matrix.");
    return null;
  }
  const next: Mat3 = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      const entry = value[i]?.[j];
      if (!isFiniteNumber(entry)) {
        errors.push("Inertia tensor contains a non-finite entry.");
        return null;
      }
      next[i]![j] = convertInertiaToKgM2(entry, unit);
    }
  }
  return next;
}

function convertRotors(rotors: unknown, unit: "mm" | "cm" | "m" | "in", errors: string[]): RotorStation[] | null {
  if (!rotors) {
    errors.push("Rotor layout is missing.");
    return null;
  }
  if (!Array.isArray(rotors)) {
    errors.push("Rotor layout must be an array.");
    return null;
  }
  const next: RotorStation[] = [];
  for (const rotor of rotors) {
    if (!rotor || typeof rotor !== "object") {
      errors.push("Rotor layout contains a rotor with a missing name or non-finite position.");
      return null;
    }
    const record = rotor as Record<string, unknown>;
    if (typeof record.name !== "string" || record.name.length === 0 || !isVec3Like(record.position) || !isFiniteVec3(record.position)) {
      errors.push("Rotor layout contains a rotor with a missing name or non-finite position.");
      return null;
    }
    const spin = parseRotorSpin(record.spin);
    if (spin === null) {
      errors.push(`Rotor "${record.name}" has invalid spin "${String(record.spin)}". Use 1, -1, cw, or ccw.`);
      return null;
    }
    next.push({
      name: record.name,
      position: {
        x: convertLengthToM(record.position.x, unit),
        y: convertLengthToM(record.position.y, unit),
        z: convertLengthToM(record.position.z, unit),
      },
      spin,
    });
  }
  return next;
}

function parseLayout(value: unknown, rotorCount: number, errors: string[]): AircraftLayout | null {
  if (value === undefined) return inferLayout(rotorCount);
  if (typeof value !== "string" || !LAYOUTS.includes(value as AircraftLayout)) {
    errors.push(`Unknown layout "${String(value)}".`);
    return null;
  }
  return value as AircraftLayout;
}

function parseOptionalPositive(value: unknown, label: string, errors: string[]): number | null {
  if (value === undefined || value === null) return null;
  if (!isFiniteNumber(value) || !(value > 0)) {
    errors.push(`${label} must be a finite positive number.`);
    return null;
  }
  return value;
}

function expectedRotorCount(layout: AircraftLayout): number | null {
  if (layout === "quadrotor" || layout === "quadplane_vtol") return 4;
  if (layout === "hexrotor") return 6;
  if (layout === "octorotor") return 8;
  return null;
}

function inferLayout(rotorCount: number): AircraftLayout {
  if (rotorCount >= 8) return "octorotor";
  if (rotorCount >= 6) return "hexrotor";
  if (rotorCount >= 4) return "quadrotor";
  if (rotorCount > 0) return "quadrotor";
  return "unknown";
}

function asDesign(raw: ExportDesign | Record<string, unknown>): Record<string, unknown> {
  if (isCadAnalysis(raw)) {
    return {
      massKg: raw.assembly.massKg,
      cg: raw.assembly.centroid,
      inertiaCg: raw.assembly.inertiaCg,
      rotors: raw.rotors,
      layout: raw.layout,
      frame: raw.frame,
      units: { length: "m", mass: "kg", inertia: "kg*m^2" },
      maxThrustPerMotorN: raw.propulsion.maxThrustPerMotorN,
      propDiameterM: raw.propulsion.propDiameterM,
      source: raw.source,
    };
  }
  return raw as Record<string, unknown>;
}

function isCadAnalysis(value: unknown): value is CadAnalysis {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return record.ok === true && typeof record.assembly === "object" && record.assembly !== null;
}

function isVec3Like(value: unknown): value is Vec3 {
  return Boolean(value) && typeof value === "object" && "x" in (value as object) && "y" in (value as object) && "z" in (value as object);
}

function isMat3Like(value: unknown): value is Mat3 {
  return Array.isArray(value) && value.length === 3 && value.every((row) => Array.isArray(row) && row.length === 3);
}
