import type { Mat3, Vec3 } from "../cad/types";

const RELATIVE_TOL = 1e-9;
const ABSOLUTE_FLOOR = 1e-18;

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isFiniteVec3(value: Vec3 | undefined): value is Vec3 {
  return Boolean(value && isFiniteNumber(value.x) && isFiniteNumber(value.y) && isFiniteNumber(value.z));
}

export function inertiaScale(inertia: Mat3): number {
  const trace = Math.abs(inertia[0][0]) + Math.abs(inertia[1][1]) + Math.abs(inertia[2][2]);
  const maxDiag = Math.max(Math.abs(inertia[0][0]), Math.abs(inertia[1][1]), Math.abs(inertia[2][2]));
  return Math.max(trace, maxDiag, ABSOLUTE_FLOOR);
}

export function isSymmetricInertia(inertia: Mat3, tol?: number): boolean {
  const limit = tol ?? Math.max(ABSOLUTE_FLOOR, RELATIVE_TOL * inertiaScale(inertia));
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      if (!isFiniteNumber(inertia[i]![j]!)) return false;
      if (Math.abs(inertia[i]![j]! - inertia[j]![i]!) > limit) return false;
    }
  }
  return true;
}

/** Sylvester criterion with a scale-aware tolerance relative to trace(I). */
export function isPositiveDefiniteInertia(inertia: Mat3): boolean {
  if (!isSymmetricInertia(inertia)) return false;
  const ixx = inertia[0][0];
  const iyy = inertia[1][1];
  const izz = inertia[2][2];
  const ixy = inertia[0][1];
  const ixz = inertia[0][2];
  const iyz = inertia[1][2];
  const scale = inertiaScale(inertia);
  const minor2 = ixx * iyy - ixy * ixy;
  const det =
    ixx * (iyy * izz - iyz * iyz) - ixy * (ixy * izz - iyz * ixz) + ixz * (ixy * iyz - iyy * ixz);
  return ixx > RELATIVE_TOL * scale && minor2 > RELATIVE_TOL * scale * scale && det > RELATIVE_TOL * scale * scale * scale;
}

export function satisfiesInertiaTriangle(inertia: Mat3, tol?: number): boolean {
  const ixx = inertia[0][0];
  const iyy = inertia[1][1];
  const izz = inertia[2][2];
  const limit = tol ?? Math.max(ABSOLUTE_FLOOR, RELATIVE_TOL * inertiaScale(inertia));
  return ixx + iyy + limit >= izz && iyy + izz + limit >= ixx && izz + ixx + limit >= iyy;
}

export function parseRotorSpin(value: unknown): 1 | -1 | null {
  if (value === undefined) return 1;
  if (value === 1 || value === "1") return 1;
  if (value === -1 || value === "-1") return -1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "ccw" || normalized === "ccw+" || normalized === "+") return 1;
    if (normalized === "cw" || normalized === "cw-" || normalized === "-") return -1;
  }
  return null;
}
