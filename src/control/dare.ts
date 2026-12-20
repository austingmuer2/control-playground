import {
  addMat,
  choleskySolve,
  cloneMat,
  frobenius,
  matMul,
  subMat,
  symmetrize,
  transpose,
  type Mat,
} from "../math/linalg";

export interface DareResult {
  P: Mat;
  K: Mat;
  iterations: number;
  residual: number;
  converged: boolean;
}

/**
 * Discrete algebraic Riccati equation via value iteration:
 *   P ← Q + Aᵀ P A − Aᵀ P B (R + Bᵀ P B)⁻¹ Bᵀ P A
 * Gain K = (R + Bᵀ P B)⁻¹ Bᵀ P A so that u = −K x.
 */
export function solveDare(A: Mat, B: Mat, Q: Mat, R: Mat, tol = 1e-10, maxIter = 2500): DareResult {
  const At = transpose(A);
  const Bt = transpose(B);
  let P = cloneMat(Q);
  let residual = Number.POSITIVE_INFINITY;
  let iterations = 0;
  let K = matMul(Bt, A); // placeholder overwritten below

  for (let i = 0; i < maxIter; i += 1) {
    iterations = i + 1;
    const BtP = matMul(Bt, P);
    const S = addMat(R, matMul(BtP, B));
    const BtPA = matMul(BtP, A);
    // K = S^{-1} BtPA  (row-wise solves)
    K = zerosLike(BtPA);
    for (let col = 0; col < BtPA[0]!.length; col += 1) {
      const rhs = BtPA.map((row) => row[col]!);
      const sol = choleskySolve(S, rhs);
      for (let r = 0; r < sol.length; r += 1) {
        K[r]![col] = sol[r]!;
      }
    }
    const AtPA = matMul(At, matMul(P, A));
    const AtPBK = matMul(At, matMul(matMul(P, B), K));
    const Pnext = symmetrize(addMat(Q, subMat(AtPA, AtPBK)));
    residual = frobenius(subMat(Pnext, P)) / Math.max(1e-12, frobenius(Pnext));
    P = Pnext;
    if (residual < tol) {
      return { P, K, iterations, residual, converged: true };
    }
  }

  return { P, K, iterations, residual, converged: residual < 1e-5 };
}

function zerosLike(a: Mat): Mat {
  return a.map((row) => row.map(() => 0));
}

export function closedLoop(A: Mat, B: Mat, K: Mat): Mat {
  return subMat(A, matMul(B, K));
}

/** Discrete LQR cost-to-go of a candidate P (debug helper). */
export function dareResidual(A: Mat, B: Mat, Q: Mat, R: Mat, P: Mat): number {
  const At = transpose(A);
  const Bt = transpose(B);
  const S = addMat(R, matMul(Bt, matMul(P, B)));
  const Krows = matMul(Bt, matMul(P, A));
  const K = zerosLike(Krows);
  for (let col = 0; col < Krows[0]!.length; col += 1) {
    const rhs = Krows.map((row) => row[col]!);
    const sol = choleskySolve(S, rhs);
    for (let r = 0; r < sol.length; r += 1) {
      K[r]![col] = sol[r]!;
    }
  }
  const rhs = addMat(Q, subMat(matMul(At, matMul(P, A)), matMul(At, matMul(matMul(P, B), K))));
  return frobenius(subMat(rhs, P));
}
