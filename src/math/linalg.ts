/** Dense row-major matrices stored as number[][]. Small n only (n ≤ 16). */

export type Mat = number[][];
export type Vec = number[];

export function zeros(rows: number, cols: number): Mat {
  const out: Mat = [];
  for (let i = 0; i < rows; i += 1) {
    out.push(new Array<number>(cols).fill(0));
  }
  return out;
}

export function zerosVec(n: number): Vec {
  return new Array<number>(n).fill(0);
}

export function eye(n: number): Mat {
  const out = zeros(n, n);
  for (let i = 0; i < n; i += 1) {
    out[i]![i] = 1;
  }
  return out;
}

export function cloneMat(a: Mat): Mat {
  return a.map((row) => row.slice());
}

export function cloneVec(a: Vec): Vec {
  return a.slice();
}

export function transpose(a: Mat): Mat {
  const rows = a.length;
  const cols = a[0]?.length ?? 0;
  const out = zeros(cols, rows);
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < cols; j += 1) {
      out[j]![i] = a[i]![j]!;
    }
  }
  return out;
}

export function matMul(a: Mat, b: Mat): Mat {
  const n = a.length;
  const m = b[0]?.length ?? 0;
  const kMax = b.length;
  const out = zeros(n, m);
  for (let i = 0; i < n; i += 1) {
    for (let k = 0; k < kMax; k += 1) {
      const aik = a[i]![k]!;
      if (aik === 0) continue;
      for (let j = 0; j < m; j += 1) {
        out[i]![j]! += aik * b[k]![j]!;
      }
    }
  }
  return out;
}

export function matVec(a: Mat, x: Vec): Vec {
  const out = zerosVec(a.length);
  for (let i = 0; i < a.length; i += 1) {
    let sum = 0;
    const row = a[i]!;
    for (let j = 0; j < x.length; j += 1) {
      sum += row[j]! * x[j]!;
    }
    out[i] = sum;
  }
  return out;
}

export function addMat(a: Mat, b: Mat): Mat {
  const out = zeros(a.length, a[0]?.length ?? 0);
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < (a[0]?.length ?? 0); j += 1) {
      out[i]![j] = a[i]![j]! + b[i]![j]!;
    }
  }
  return out;
}

export function subMat(a: Mat, b: Mat): Mat {
  const out = zeros(a.length, a[0]?.length ?? 0);
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < (a[0]?.length ?? 0); j += 1) {
      out[i]![j] = a[i]![j]! - b[i]![j]!;
    }
  }
  return out;
}

export function scaleMat(a: Mat, s: number): Mat {
  return a.map((row) => row.map((v) => v * s));
}

export function addVec(a: Vec, b: Vec): Vec {
  return a.map((v, i) => v + b[i]!);
}

export function subVec(a: Vec, b: Vec): Vec {
  return a.map((v, i) => v - b[i]!);
}

export function scaleVec(a: Vec, s: number): Vec {
  return a.map((v) => v * s);
}

export function dot(a: Vec, b: Vec): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    sum += a[i]! * b[i]!;
  }
  return sum;
}

export function normInf(a: Mat): number {
  let max = 0;
  for (const row of a) {
    let sum = 0;
    for (const v of row) {
      sum += Math.abs(v);
    }
    if (sum > max) max = sum;
  }
  return max;
}

export function frobenius(a: Mat): number {
  let sum = 0;
  for (const row of a) {
    for (const v of row) {
      sum += v * v;
    }
  }
  return Math.sqrt(sum);
}

export function symmetrize(a: Mat): Mat {
  const n = a.length;
  const out = cloneMat(a);
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const v = 0.5 * (a[i]![j]! + a[j]![i]!);
      out[i]![j] = v;
      out[j]![i] = v;
    }
  }
  return out;
}

export function diag(values: Vec): Mat {
  const out = zeros(values.length, values.length);
  for (let i = 0; i < values.length; i += 1) {
    out[i]![i] = values[i]!;
  }
  return out;
}

/** Solve A x = b with Gaussian elimination and partial pivoting. */
export function solve(A: Mat, b: Vec): Vec {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]!]);

  for (let k = 0; k < n; k += 1) {
    let pivot = k;
    let best = Math.abs(M[k]![k]!);
    for (let i = k + 1; i < n; i += 1) {
      const mag = Math.abs(M[i]![k]!);
      if (mag > best) {
        best = mag;
        pivot = i;
      }
    }
    if (best < 1e-14) {
      throw new Error("Singular matrix in solve()");
    }
    if (pivot !== k) {
      const tmp = M[k]!;
      M[k] = M[pivot]!;
      M[pivot] = tmp;
    }
    const akk = M[k]![k]!;
    for (let i = k + 1; i < n; i += 1) {
      const factor = M[i]![k]! / akk;
      for (let j = k; j <= n; j += 1) {
        M[i]![j]! -= factor * M[k]![j]!;
      }
    }
  }

  const x = zerosVec(n);
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = M[i]![n]!;
    for (let j = i + 1; j < n; j += 1) {
      sum -= M[i]![j]! * x[j]!;
    }
    x[i] = sum / M[i]![i]!;
  }
  return x;
}

export function invert(A: Mat): Mat {
  const n = A.length;
  const inv = zeros(n, n);
  for (let j = 0; j < n; j += 1) {
    const e = zerosVec(n);
    e[j] = 1;
    const col = solve(A, e);
    for (let i = 0; i < n; i += 1) {
      inv[i]![j] = col[i]!;
    }
  }
  return inv;
}

/** Cholesky factor L such that A = L Lᵀ. Adds jitter if needed. */
export function cholesky(A: Mat, jitter = 1e-10): Mat {
  const n = A.length;
  const L = zeros(n, n);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      let sum = A[i]![j]!;
      for (let k = 0; k < j; k += 1) {
        sum -= L[i]![k]! * L[j]![k]!;
      }
      if (i === j) {
        const diagVal = sum + (sum <= 0 ? jitter : 0);
        if (diagVal <= 0) {
          throw new Error("Matrix is not positive definite");
        }
        L[i]![j] = Math.sqrt(diagVal);
      } else {
        L[i]![j] = sum / L[j]![j]!;
      }
    }
  }
  return L;
}

export function choleskySolveFactored(L: Mat, b: Vec): Vec {
  const n = L.length;
  const y = zerosVec(n);
  for (let i = 0; i < n; i += 1) {
    let sum = b[i]!;
    for (let k = 0; k < i; k += 1) {
      sum -= L[i]![k]! * y[k]!;
    }
    y[i] = sum / L[i]![i]!;
  }
  const x = zerosVec(n);
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = y[i]!;
    for (let k = i + 1; k < n; k += 1) {
      sum -= L[k]![i]! * x[k]!;
    }
    x[i] = sum / L[i]![i]!;
  }
  return x;
}

export function choleskySolve(A: Mat, b: Vec): Vec {
  return choleskySolveFactored(cholesky(A), b);
}

/** Scaling-and-squaring matrix exponential. */
export function expm(A: Mat): Mat {
  const n = A.length;
  const nrm = normInf(A);
  const squarings = nrm > 0.5 ? Math.ceil(Math.log2(nrm / 0.5)) : 0;
  const scale = 2 ** squarings;
  const B = scaleMat(A, 1 / scale);

  let term = eye(n);
  let result = eye(n);
  for (let k = 1; k <= 18; k += 1) {
    term = scaleMat(matMul(term, B), 1 / k);
    result = addMat(result, term);
  }
  for (let i = 0; i < squarings; i += 1) {
    result = matMul(result, result);
  }
  return result;
}

/**
 * Zero-order-hold discretization: A_d = e^{A h}, B_d = ∫ e^{A s} ds B
 * via the Van Loan / augmented exponential.
 */
export function discretizeZoh(A: Mat, B: Mat, h: number): { Ad: Mat; Bd: Mat } {
  const n = A.length;
  const m = B[0]?.length ?? 0;
  const aug = zeros(n + m, n + m);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      aug[i]![j] = A[i]![j]! * h;
    }
    for (let j = 0; j < m; j += 1) {
      aug[i]![n + j] = B[i]![j]! * h;
    }
  }
  const expAug = expm(aug);
  const Ad = zeros(n, n);
  const Bd = zeros(n, m);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      Ad[i]![j] = expAug[i]![j]!;
    }
    for (let j = 0; j < m; j += 1) {
      Bd[i]![j] = expAug[i]![n + j]!;
    }
  }
  return { Ad, Bd };
}

export function spectralRadiusPower(A: Mat, iters = 40): number {
  const n = A.length;
  let v: Vec = zerosVec(n).map((_, i) => (i === 0 ? 1 : 0.3));
  let lambda = 0;
  for (let k = 0; k < iters; k += 1) {
    const Av = matVec(A, v);
    const nrm = Math.sqrt(dot(Av, Av));
    if (nrm < 1e-18) {
      return 0;
    }
    v = scaleVec(Av, 1 / nrm);
    lambda = nrm;
  }
  return lambda;
}
