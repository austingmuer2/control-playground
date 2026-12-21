import type { AircraftLayout, CadAnalysis, Mat3, RotorStation, Vec3 } from "../cad/types";
import { toFluPoint, toFluTensor } from "./frames";
import type { ExportDesign, ExportFrame, ExportInput, ExportUnits, NormalizedDesign } from "./types";
import { convertInertiaToKgM2, convertLengthToM, convertMassToKg } from "./units";
import { isFiniteNumber, isFiniteVec3 } from "./validate";

export interface NormalizeOutcome {
  design: NormalizedDesign | null;
  errors: string[];
  warnings: string[];
  sourceFrame: ExportFrame | "unknown";
  source: string;
}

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

function normalizeDesign(design: ExportDesign): NormalizeOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  const units = design.units ?? {};
  const frame = design.frame ?? "flu";
  const source = design.source ?? "design-config";

  const massKg = convertOptionalMass(design.massKg, units, errors);
  const cg = convertOptionalPoint(design.cg, units, "CG", errors);
  const inertia = convertOptionalInertia(design.inertiaCg, units, errors);
  const rotors = convertRotors(design.rotors, units, errors);
  const layout = design.layout ?? inferLayout(rotors?.length ?? 0);

  if (massKg !== null && cg && inertia && rotors) {
    return finish({
      massKg,
      cg,
      inertia,
      rotors,
      layout,
      frame,
      source,
      maxThrustPerMotorN: design.maxThrustPerMotorN ?? null,
      propDiameterM: design.propDiameterM ?? null,
      errors,
      warnings,
    });
  }
  return { design: null, errors, warnings, sourceFrame: frame, source };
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
  const design: ExportDesign = {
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
  if (args.maxThrustPerMotorN === null) {
    warnings.push("maxThrustPerMotorN missing; hover-throttle estimate omitted.");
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

function convertOptionalMass(value: number | undefined, units: ExportUnits, errors: string[]): number | null {
  if (value === undefined) {
    errors.push("Mass is missing.");
    return null;
  }
  if (!isFiniteNumber(value)) {
    errors.push("Mass is not a finite number.");
    return null;
  }
  return convertMassToKg(value, units.mass ?? "kg");
}

function convertOptionalPoint(value: Vec3 | undefined, units: ExportUnits, label: string, errors: string[]): Vec3 | null {
  if (!value) {
    errors.push(`${label} / centroid is missing.`);
    return null;
  }
  if (!isFiniteVec3(value)) {
    errors.push(`${label} / centroid is not finite.`);
    return null;
  }
  const scale = units.length ?? "m";
  return {
    x: convertLengthToM(value.x, scale),
    y: convertLengthToM(value.y, scale),
    z: convertLengthToM(value.z, scale),
  };
}

function convertOptionalInertia(value: Mat3 | undefined, units: ExportUnits, errors: string[]): Mat3 | null {
  if (!value) {
    errors.push("Inertia tensor is missing.");
    return null;
  }
  const unit = units.inertia ?? "kg*m^2";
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

function convertRotors(
  rotors: ExportDesign["rotors"] | undefined,
  units: ExportUnits,
  errors: string[],
): RotorStation[] | null {
  if (!rotors) {
    errors.push("Rotor layout is missing.");
    return null;
  }
  const next: RotorStation[] = [];
  for (const rotor of rotors) {
    if (!rotor?.name || !isFiniteVec3(rotor.position)) {
      errors.push("Rotor layout contains a rotor with a missing name or non-finite position.");
      return null;
    }
    const scale = units.length ?? "m";
    next.push({
      name: rotor.name,
      position: {
        x: convertLengthToM(rotor.position.x, scale),
        y: convertLengthToM(rotor.position.y, scale),
        z: convertLengthToM(rotor.position.z, scale),
      },
      spin: rotor.spin === -1 ? -1 : 1,
    });
  }
  return next;
}

function inferLayout(rotorCount: number): AircraftLayout {
  if (rotorCount >= 8) return "octorotor";
  if (rotorCount >= 6) return "hexrotor";
  if (rotorCount >= 4) return "quadrotor";
  if (rotorCount > 0) return "quadrotor";
  return "unknown";
}

function asDesign(raw: ExportDesign | Record<string, unknown>): ExportDesign {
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
  return raw as ExportDesign;
}

function isCadAnalysis(value: unknown): value is CadAnalysis {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return record.ok === true && typeof record.assembly === "object" && record.assembly !== null;
}
