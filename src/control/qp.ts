import {
  addMat,
  cholesky,
  choleskySolveFactored,
  cloneVec,
  matMul,
  matVec,
  transpose,
  zeros,
  zerosVec,
  type Mat,
  type Vec,
} from "../math/linalg";

export interface QpProblem {
  H: Mat;
  g: Vec;
  A: Mat;
  l: Vec;
  u: Vec;
}

export interface QpResult {
  x: Vec;
  iterations: number;
  residual: number;
  solved: boolean;
}

/**
 * Condensed ADMM QP (OSQP-style) for
 *   min ½ xᵀ H x + gᵀ x    s.t.  l ≤ A x ≤ u
 * Factorization of (H + σI + ρ Aᵀ A) is reused across iterations.
 */
export function solveQpAdmm(
  problem: QpProblem,
  warmStart?: Vec,
  maxIter = 60,
  rho = 1.0,
  sigma = 1e-6,
): QpResult {
  const n = problem.H.length;
  const m = problem.A.length;
  const At = transpose(problem.A);
  const AtA = matMul(At, problem.A);
  const P = addMat(problem.H, scaleDiag(n, sigma));
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      P[i]![j]! += rho * AtA[i]![j]!;
    }
  }
  const L = cholesky(P);

  let x = warmStart && warmStart.length === n ? cloneVec(warmStart) : zerosVec(n);
  let z = matVec(problem.A, x);
  const y = zerosVec(m);

  let residual = Number.POSITIVE_INFINITY;
  let iterations = 0;
  for (let k = 0; k < maxIter; k += 1) {
    iterations = k + 1;
    const rhs = zerosVec(n);
    const Aty = matVec(At, subScaled(z, y, rho));
    for (let i = 0; i < n; i += 1) {
      rhs[i] = sigma * x[i]! - problem.g[i]! + rho * Aty[i]!;
    }
    x = choleskySolveFactored(L, rhs);
    const Ax = matVec(problem.A, x);
    const zPrev = z;
    z = zerosVec(m);
    for (let i = 0; i < m; i += 1) {
      const v = Ax[i]! + y[i]! / rho;
      z[i] = Math.min(problem.u[i]!, Math.max(problem.l[i]!, v));
    }
    let rNorm = 0;
    for (let i = 0; i < m; i += 1) {
      const r = Ax[i]! - z[i]!;
      y[i]! += r;
      rNorm += r * r;
      rNorm += (z[i]! - zPrev[i]!) ** 2;
    }
    residual = Math.sqrt(rNorm);
    if (residual < 1e-5) {
      break;
    }
  }

  return { x, iterations, residual, solved: residual < 5e-3 };
}

function scaleDiag(n: number, s: number): Mat {
  const out = zeros(n, n);
  for (let i = 0; i < n; i += 1) {
    out[i]![i] = s;
  }
  return out;
}

function subScaled(z: Vec, y: Vec, rho: number): Vec {
  return z.map((v, i) => v - y[i]! / rho);
}
