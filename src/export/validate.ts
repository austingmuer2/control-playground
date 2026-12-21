import type { Mat3, Vec3 } from "../cad/types";

const SYMMETRY_TOL = 1e-9;
const PD_TOL = 1e-12;

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isFiniteVec3(value: Vec3 | undefined): value is Vec3 {
  return Boolean(value && isFiniteNumber(value.x) && isFiniteNumber(value.y) && isFiniteNumber(value.z));
}

export function isSymmetricInertia(inertia: Mat3, tol = SYMMETRY_TOL): boolean {
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      if (!isFiniteNumber(inertia[i]![j]!)) return false;
      if (Math.abs(inertia[i]![j]! - inertia[j]![i]!) > tol) return false;
    }
  }
  return true;
}

/** Sylvester criterion for a real symmetric 3×3 tensor. */
export function isPositiveDefiniteInertia(inertia: Mat3): boolean {
  if (!isSymmetricInertia(inertia)) return false;
  const ixx = inertia[0][0];
  const iyy = inertia[1][1];
  const izz = inertia[2][2];
  const ixy = inertia[0][1];
  const ixz = inertia[0][2];
  const iyz = inertia[1][2];
  const minor2 = ixx * iyy - ixy * ixy;
  const det =
    ixx * (iyy * izz - iyz * iyz) - ixy * (ixy * izz - iyz * ixz) + ixz * (ixy * iyz - iyy * ixz);
  return ixx > PD_TOL && minor2 > PD_TOL && det > PD_TOL;
}

export function satisfiesInertiaTriangle(inertia: Mat3, tol = 1e-9): boolean {
  const ixx = inertia[0][0];
  const iyy = inertia[1][1];
  const izz = inertia[2][2];
  return ixx + iyy + tol >= izz && iyy + izz + tol >= ixx && izz + ixx + tol >= iyy;
}
