import type { InertiaUnit, LengthUnit, MassUnit } from "./types";

export function convertLengthToM(value: number, unit: LengthUnit = "m"): number {
  if (unit === "mm") return value * 0.001;
  if (unit === "cm") return value * 0.01;
  if (unit === "in") return value * 0.0254;
  return value;
}

export function convertMassToKg(value: number, unit: MassUnit = "kg"): number {
  if (unit === "g") return value * 0.001;
  return value;
}

export function convertInertiaToKgM2(value: number, unit: InertiaUnit = "kg*m^2"): number {
  if (unit === "kg*mm^2") return value * 1e-6;
  if (unit === "g*mm^2") return value * 1e-9;
  if (unit === "kg*cm^2") return value * 1e-4;
  return value;
}

/** Deterministic SI formatting: 9 decimal places, no negative zero, no exponent. */
export function formatSi(value: number): string {
  if (!Number.isFinite(value)) {
    throw new Error(`Cannot format non-finite value ${value}`);
  }
  const rounded = Number(value.toFixed(9));
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return normalized.toFixed(9).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") || "0";
}

export function roundSi(value: number): number {
  const rounded = Number(value.toFixed(9));
  return Object.is(rounded, -0) ? 0 : rounded;
}
