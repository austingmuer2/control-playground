import { diag, discretizeZoh, zeros, type Mat } from "../math/linalg";
import type { QuadParams } from "../sim/types";

export interface HoverModel {
  A: Mat;
  B: Mat;
  Ad: Mat;
  Bd: Mat;
  dt: number;
}

/**
 * Hover linearization of the planar quadrotor, state [x, z, θ, vx, vz, ω],
 * input [T, τ] with T the collective thrust and τ the body torque.
 *
 *   ẍ ≈ −g θ − (c/m) vx
 *   z̈ ≈ (T − mg)/m − (c/m) vz
 *   θ̈ = τ/I − (c_θ/I) ω
 */
export function hoverContinuous(params: QuadParams): { A: Mat; B: Mat } {
  const { mass: m, inertia: I, gravity: g, linearDrag: c, angularDrag: cth } = params;
  const A = zeros(6, 6);
  A[0]![3] = 1;
  A[1]![4] = 1;
  A[2]![5] = 1;
  A[3]![2] = -g;
  A[3]![3] = -c / m;
  A[4]![4] = -c / m;
  A[5]![5] = -cth / I;

  const B = zeros(6, 2);
  B[4]![0] = 1 / m;
  B[5]![1] = 1 / I;
  return { A, B };
}

export function hoverDiscrete(params: QuadParams, dt: number): HoverModel {
  const { A, B } = hoverContinuous(params);
  const { Ad, Bd } = discretizeZoh(A, B, dt);
  return { A, B, Ad, Bd, dt };
}

/** Augment discrete plant with integral states on x and z tracking error. */
export function augmentLqi(Ad: Mat, Bd: Mat, dt: number): { Ad: Mat; Bd: Mat } {
  const n = 8;
  const A = zeros(n, n);
  const B = zeros(n, 2);
  for (let i = 0; i < 6; i += 1) {
    for (let j = 0; j < 6; j += 1) {
      A[i]![j] = Ad[i]![j]!;
    }
    B[i]![0] = Bd[i]![0]!;
    B[i]![1] = Bd[i]![1]!;
  }
  // xI_x[k+1] = xI_x + dt (x_ref − x)  → depends on −x
  A[6]![0] = -dt;
  A[6]![6] = 1;
  A[7]![1] = -dt;
  A[7]![7] = 1;
  return { Ad: A, Bd: B };
}

export function brysonWeights(params: QuadParams): { Q: Mat; R: Mat; Qi: number[] } {
  const Q = diag([
    1 / 0.45 ** 2, // x
    1 / 0.35 ** 2, // z
    1 / ((12 * Math.PI) / 180) ** 2, // θ
    1 / 1.4 ** 2, // vx
    1 / 1.1 ** 2, // vz
    1 / 2.2 ** 2, // ω
  ]);
  const hover = params.mass * params.gravity;
  const R = diag([1 / Math.max(1.5, 0.45 * hover) ** 2, 1 / Math.max(0.08, 0.35 * params.armLength * params.maxThrustPerRotor) ** 2]);
  return { Q, R, Qi: [1 / 0.8 ** 2, 1 / 0.6 ** 2] };
}
