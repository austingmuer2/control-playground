import type { CadPart, MassOverrideSpec } from "./types";

const DEFAULT_TOTAL_MASS_KG = 1.5;
const DEFAULT_THRUST_N = 8;
const DEFAULT_PROP_M = 0.254;
const DEFAULT_ESC_TAU = 0.035;
const DEFAULT_PUSHER_N = 12;
const DEFAULT_CLMAX = 1.2;

export interface AssignedMasses {
  parts: CadPart[];
  totalMassKg: number;
  uniformDensity: boolean;
  densityKgM3: number | null;
  warnings: string[];
  unmatchedPartMassKeys: string[];
  propulsion: {
    maxThrustPerMotorN: number;
    propDiameterM: number;
    propDiameterSource: "spec" | "cad" | "default";
    escTauS: number;
    pusherMaxThrustN: number;
    wingCLMax: number;
  };
}

export function assignMasses(parts: CadPart[], spec: MassOverrideSpec | undefined): AssignedMasses {
  const warnings: string[] = [];
  const next = parts.map((part) => ({ ...part }));
  const explicit = new Map<string, number>();
  const unmatchedPartMassKeys: string[] = [];
  const byLower = new Map(next.map((part) => [part.name.toLowerCase(), part.name]));

  if (spec?.partMasses) {
    for (const [name, mass] of Object.entries(spec.partMasses)) {
      const exact = next.find((part) => part.name === name);
      const matched = exact?.name ?? byLower.get(name.toLowerCase());
      if (!matched) {
        unmatchedPartMassKeys.push(name);
        continue;
      }
      if (!exact) {
        warnings.push(`partMasses key "${name}" matched CAD part "${matched}" case-insensitively.`);
      }
      explicit.set(matched, mass);
    }
    if (unmatchedPartMassKeys.length > 0) {
      warnings.push(`unmatchedPartMassKeys: ${unmatchedPartMassKeys.join(", ")}`);
    }
  }
  if (spec?.partMassPatterns) {
    for (const part of next) {
      for (const rule of spec.partMassPatterns) {
        if (new RegExp(rule.pattern, "i").test(part.name)) {
          explicit.set(part.name, rule.massKg);
        }
      }
    }
  }

  let assigned = 0;
  let assignedVolume = 0;
  for (const part of next) {
    const mass = explicit.get(part.name);
    if (mass !== undefined) {
      part.massKg = mass;
      assigned += mass;
      assignedVolume += part.volumeM3;
    }
  }

  const totalVolume = next.reduce((sum, part) => sum + part.volumeM3, 0);
  const remaining = next.filter((part) => !explicit.has(part.name));
  const remainingVolume = remaining.reduce((sum, part) => sum + part.volumeM3, 0);
  let uniformDensity = explicit.size === 0;
  let totalMassKg = spec?.totalMassKg ?? (explicit.size > 0 ? assigned : DEFAULT_TOTAL_MASS_KG);

  if (explicit.size === 0) {
    if (spec?.partMasses && spec.totalMassKg === undefined) {
      warnings.push("partMasses was supplied but no CAD parts matched; assembly mass is 0 kg.");
      return finish(next, 0, false, null, warnings, spec, unmatchedPartMassKeys);
    }
    if (spec?.totalMassKg === undefined) {
      warnings.push(`No totalMassKg provided; defaulted assembly mass to ${DEFAULT_TOTAL_MASS_KG} kg.`);
    }
    warnings.push("No per-part masses provided; scaled mass uniformly from solid volume (uniform-density assumption).");
    const density = totalVolume > 1e-18 ? totalMassKg / totalVolume : 0;
    for (const part of next) {
      part.massKg = density * part.volumeM3;
    }
    return finish(next, totalMassKg, true, density, warnings, spec, unmatchedPartMassKeys);
  }

  if (spec?.totalMassKg !== undefined) {
    totalMassKg = spec.totalMassKg;
    const leftover = Math.max(0, totalMassKg - assigned);
    if (remaining.length > 0 && remainingVolume > 1e-18) {
      const density = leftover / remainingVolume;
      for (const part of remaining) part.massKg = density * part.volumeM3;
      uniformDensity = false;
      warnings.push("Unspecified parts received the residual mass scaled by volume.");
    } else if (remaining.length > 0) {
      const each = leftover / remaining.length;
      for (const part of remaining) part.massKg = each;
    }
  } else {
    totalMassKg = assigned;
    if (remaining.length > 0) {
      warnings.push("Some parts had no mass override and no totalMassKg; those parts were left at 0 kg.");
    }
  }

  const density = totalVolume > 1e-18 ? totalMassKg / totalVolume : null;
  void assignedVolume;
  if (spec?.partMasses && totalMassKg <= 0) {
    warnings.push("partMasses was supplied but the assigned assembly mass is <= 0 kg.");
  }
  return finish(next, totalMassKg, uniformDensity, density, warnings, spec, unmatchedPartMassKeys);
}

function finish(
  parts: CadPart[],
  totalMassKg: number,
  uniformDensity: boolean,
  densityKgM3: number | null,
  warnings: string[],
  spec: MassOverrideSpec | undefined,
  unmatchedPartMassKeys: string[],
): AssignedMasses {
  return {
    parts,
    totalMassKg,
    uniformDensity,
    densityKgM3,
    warnings,
    unmatchedPartMassKeys,
    propulsion: {
      maxThrustPerMotorN: spec?.maxThrustPerMotorN ?? DEFAULT_THRUST_N,
      ...resolvePropDiameter(parts, spec),
      escTauS: spec?.escTauS ?? DEFAULT_ESC_TAU,
      pusherMaxThrustN: spec?.pusherMaxThrustN ?? DEFAULT_PUSHER_N,
      wingCLMax: spec?.wingCLMax ?? DEFAULT_CLMAX,
    },
  };
}

export function inferLiftPropDiameterM(parts: CadPart[]): number | null {
  const liftProps = parts.filter((part) => isLiftProp(part));
  const source = liftProps.length > 0 ? liftProps : parts.filter((part) => isLiftRotor(part));
  if (source.length === 0) return null;
  const spans = source
    .map((part) => part.horizontalDiameterM ?? bboxFallbackDiameter(part))
    .filter((span) => span > 0.05);
  if (spans.length === 0) return null;
  spans.sort((a, b) => a - b);
  return spans[Math.floor(spans.length / 2)]!;
}

function resolvePropDiameter(
  parts: CadPart[],
  spec: MassOverrideSpec | undefined,
): { propDiameterM: number; propDiameterSource: "spec" | "cad" | "default" } {
  if (spec?.propDiameterM !== undefined) {
    return { propDiameterM: spec.propDiameterM, propDiameterSource: "spec" };
  }
  const inferred = inferLiftPropDiameterM(parts);
  if (inferred !== null) return { propDiameterM: inferred, propDiameterSource: "cad" };
  return { propDiameterM: DEFAULT_PROP_M, propDiameterSource: "default" };
}

function isLiftProp(part: CadPart): boolean {
  const name = part.name.toLowerCase();
  if (name.includes("pusher")) return false;
  return part.role === "prop" || /^prop/.test(name);
}

function bboxFallbackDiameter(part: CadPart): number {
  const dx = part.boundingBox.max.x - part.boundingBox.min.x;
  const dy = part.boundingBox.max.y - part.boundingBox.min.y;
  return Math.max(dx, dy);
}

function isLiftRotor(part: CadPart): boolean {
  const name = part.name.toLowerCase();
  if (name.includes("pusher")) return false;
  return part.role === "motor" || /rotor/.test(name);
}
