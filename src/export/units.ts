import type { InertiaUnit, LengthUnit, MassUnit } from "./types";

export const LENGTH_UNITS = ["mm", "cm", "m", "in"] as const;
export const MASS_UNITS = ["kg", "g"] as const;
export const INERTIA_UNITS = ["kg*m^2", "kg*mm^2", "g*mm^2", "kg*cm^2"] as const;

export function parseLengthUnit(value: unknown): LengthUnit | null {
  if (value === undefined) return "m";
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return (LENGTH_UNITS as readonly string[]).includes(normalized) ? (normalized as LengthUnit) : null;
}

export function parseMassUnit(value: unknown): MassUnit | null {
  if (value === undefined) return "kg";
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return (MASS_UNITS as readonly string[]).includes(normalized) ? (normalized as MassUnit) : null;
}

export function parseInertiaUnit(value: unknown): InertiaUnit | null {
  if (value === undefined) return "kg*m^2";
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase().replace(/·/g, "*").replace(/²/g, "^2");
  return (INERTIA_UNITS as readonly string[]).includes(normalized) ? (normalized as InertiaUnit) : null;
}

export function convertLengthToM(value: number, unit: LengthUnit = "m"): number {
  if (unit === "mm") return value * 0.001;
  if (unit === "cm") return value * 0.01;
  if (unit === "in") return value * 0.0254;
  if (unit === "m") return value;
  throw new Error(`Unsupported length unit "${String(unit)}"`);
}

export function convertMassToKg(value: number, unit: MassUnit = "kg"): number {
  if (unit === "g") return value * 0.001;
  if (unit === "kg") return value;
  throw new Error(`Unsupported mass unit "${String(unit)}"`);
}

export function convertInertiaToKgM2(value: number, unit: InertiaUnit = "kg*m^2"): number {
  if (unit === "kg*mm^2") return value * 1e-6;
  if (unit === "g*mm^2") return value * 1e-9;
  if (unit === "kg*cm^2") return value * 1e-4;
  if (unit === "kg*m^2") return value;
  throw new Error(`Unsupported inertia unit "${String(unit)}"`);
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
