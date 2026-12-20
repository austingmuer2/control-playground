import {
  cloneVec,
  matMul,
  matVec,
  transpose,
  zeros,
  zerosVec,
  type Mat,
  type Vec,
} from "../math/linalg";
import { clamp, cloneParams, DEFAULT_PARAMS, hoverThrustTotal } from "../sim/params";
import type { QuadParams, QuadState, Vec2 } from "../sim/types";
import { allocateAttitudePriority } from "./allocation";
import { solveDare } from "./dare";
import { brysonWeights, hoverDiscrete } from "./linearize";
import { solveQpAdmm } from "./qp";
import type { ControlOutput, Controller, ControllerDiagnostics } from "./types";

export interface MpcWeights {
  qScale: number;
  rScale: number;
  horizon: number;
  rateHz: number;
}

export const DEFAULT_MPC_WEIGHTS: MpcWeights = {
  qScale: 1,
  rScale: 1,
  horizon: 16,
  rateHz: 40,
};

function stateVec(state: QuadState): Vec {
  return [state.x, state.z, state.theta, state.vx, state.vz, state.omega];
}

/**
 * Linear condensed MPC around hover. Decision variables are [ΔT, τ] over N steps.
 * Hard constraints: collective thrust, torque, and predicted tilt.
 * Runs at 20–50 Hz and holds the first move (ZOH) between solves.
 */
export class MpcController implements Controller {
  readonly id = "mpc" as const;
  readonly name = "Constrained MPC";
  private params: QuadParams;
  private weights: MpcWeights;
  private Ad: Mat = zeros(6, 6);
  private Bd: Mat = zeros(6, 2);
  private H: Mat = zeros(2, 2);
  private Phi: Mat = zeros(6, 6);
  private Gamma: Mat = zeros(6, 2);
  private Q: Mat = zeros(6, 6);
  private R: Mat = zeros(2, 2);
  private Pterm: Mat = zeros(6, 6);
  private lastU: Vec = [0, 0];
  private warm: Vec = [];
  private holdTime = 0;
  private lastSaturated = false;
  private lastSolveMs = 0;
  private lastCost = 0;
  private ix = 0;
  private iz = 0;

  constructor(params: QuadParams = DEFAULT_PARAMS, weights: MpcWeights = DEFAULT_MPC_WEIGHTS) {
    this.params = cloneParams(params);
    this.weights = { ...weights };
    this.rebuild();
  }

  setWeights(weights: MpcWeights): void {
    this.weights = { ...weights };
    this.rebuild();
  }

  getWeights(): MpcWeights {
    return { ...this.weights };
  }

  setVehicleParams(params: QuadParams): void {
    this.params = cloneParams(params);
    this.rebuild();
  }

  reset(_state?: QuadState, _ref?: Vec2): void {
    this.lastU = [0, 0];
    this.warm = [];
    this.holdTime = 0;
    this.ix = 0;
    this.iz = 0;
    this.lastSaturated = false;
  }

  setReference(_ref: Vec2): void {
    // Keep integral trim and warm start.
  }

  diagnostics(): ControllerDiagnostics {
    return { solveMs: this.lastSolveMs, saturated: this.lastSaturated, cost: this.lastCost };
  }

  update(state: QuadState, reference: Vec2, dt: number): ControlOutput {
    this.ix = clamp(this.ix + dt * (reference.x - state.x), -2.5, 2.5);
    this.iz = clamp(this.iz + dt * (reference.z - state.z), -2.0, 2.0);
    this.holdTime += dt;
    const period = 1 / this.weights.rateHz;
    if (this.holdTime + 1e-12 >= period || this.warm.length === 0) {
      this.holdTime = 0;
      this.solve(state, reference);
    }

    const hover = hoverThrustTotal(this.params);
    const thrust = hover + this.lastU[0]!;
    const torque = this.lastU[1]!;
    const allocated = allocateAttitudePriority(thrust, torque, this.params);
    this.lastSaturated = allocated.saturated;
    return {
      thrusts: allocated.thrusts,
      totalThrust: allocated.thrusts.left + allocated.thrusts.right,
      thetaDes: 0,
      thrustDes: thrust,
      torque,
      saturated: allocated.saturated,
      solveMs: this.lastSolveMs,
    };
  }

  /** Exposed for tests: predicted tilt sequence for a candidate input plan. */
  predictTilt(state: QuadState, plan: Vec): number[] {
    const N = this.weights.horizon;
    const tilts: number[] = [];
    let x = stateVec(state);
    for (let k = 0; k < N; k += 1) {
      const u = [plan[2 * k] ?? 0, plan[2 * k + 1] ?? 0];
      x = addVec(matVec(this.Ad, x), matVec(this.Bd, u));
      tilts.push(x[2]!);
    }
    return tilts;
  }

  private solve(state: QuadState, reference: Vec2): void {
    const t0 = nowMs();
    const N = this.weights.horizon;
    const nU = 2 * N;
    const x0 = stateVec(state);
    const xRef = [reference.x, reference.z, 0, 0, 0, 0];
    // Integral trim shifts the position reference slightly so steady wind is rejected.
    xRef[0]! += 0.35 * this.ix;
    xRef[1]! += 0.35 * this.iz;

    const g = zerosVec(nU);
    // Cost: Σ (x_k − r)ᵀ Q (x_k − r) + uᵀ R u  with x = Phi x0 + Gamma U
    // g = Gammaᵀ Qbar (Phi x0 − Xref)
    const dx0 = x0.map((v, i) => v - xRef[i]!);
    const PhiDx = matVec(this.Phi, dx0);
    const Gt = transpose(this.Gamma);
    // Build Qbar * (Phi x0 - xref) stacked
    const QbarErr = zerosVec(6 * N);
    for (let k = 0; k < N; k += 1) {
      const Qk = k === N - 1 ? this.Pterm : this.Q;
      const slice = PhiDx.slice(6 * k, 6 * k + 6);
      const Qs = matVec(Qk, slice);
      for (let i = 0; i < 6; i += 1) {
        QbarErr[6 * k + i] = Qs[i]!;
      }
    }
    const gState = matVec(Gt, QbarErr);
    for (let i = 0; i < nU; i += 1) {
      g[i] = gState[i]!;
    }

    const hover = hoverThrustTotal(this.params);
    const dTmin = 2 * this.params.minThrustPerRotor - hover;
    const dTmax = 2 * this.params.maxThrustPerRotor - hover;
    const tauMax = this.params.armLength * this.params.maxThrustPerRotor;
    const tiltMax = this.params.maxTilt;

    const nCons = nU + N; // input boxes + predicted tilt
    const A = zeros(nCons, nU);
    const l = zerosVec(nCons);
    const u = zerosVec(nCons);
    for (let k = 0; k < N; k += 1) {
      A[2 * k]![2 * k] = 1;
      A[2 * k + 1]![2 * k + 1] = 1;
      l[2 * k] = dTmin;
      u[2 * k] = dTmax;
      l[2 * k + 1] = -tauMax;
      u[2 * k + 1] = tauMax;
    }
    // θ_{k+1} = row 2 of (Phi x0 + Gamma U)
    for (let k = 0; k < N; k += 1) {
      const row = nU + k;
      const thetaFree = matVec(this.Phi, x0)[6 * k + 2]!;
      for (let j = 0; j < nU; j += 1) {
        A[row]![j] = this.Gamma[6 * k + 2]![j]!;
      }
      l[row] = -tiltMax - thetaFree;
      u[row] = tiltMax - thetaFree;
    }

    const warm = this.warm.length === nU ? this.warm : zerosVec(nU);
    const result = solveQpAdmm({ H: this.H, g, A, l, u }, warm, 80, 8);
    const finite = result.x.every((v) => Number.isFinite(v));
    let plan = result.x;
    if (!finite && this.warm.length === nU) {
      plan = shiftPlan(this.warm);
    } else if (!finite) {
      plan = zerosVec(nU);
    }
    this.warm = cloneVec(plan);
    this.lastU = [plan[0] ?? 0, plan[1] ?? 0];
    this.lastU[0] = clamp(this.lastU[0]!, dTmin, dTmax);
    this.lastU[1] = clamp(this.lastU[1]!, -tauMax, tauMax);
    this.lastCost = result.residual;
    this.lastSolveMs = nowMs() - t0;
  }

  private rebuild(): void {
    const h = 1 / this.weights.rateHz;
    const model = hoverDiscrete(this.params, h);
    this.Ad = model.Ad;
    this.Bd = model.Bd;
    const base = brysonWeights(this.params);
    this.Q = base.Q.map((row, i) =>
      row.map((v) => v * this.weights.qScale * (i === 0 || i === 1 ? 2.4 : i === 2 ? 1.8 : 1)),
    );
    this.R = base.R.map((row) => row.map((v) => v * this.weights.rScale));
    this.R[0]![0]! += 1e-6;
    this.R[1]![1]! += 1e-6;
    const dare = solveDare(this.Ad, this.Bd, this.Q, this.R);
    this.Pterm = dare.P;

    const N = this.weights.horizon;
    this.Phi = zeros(6 * N, 6);
    this.Gamma = zeros(6 * N, 2 * N);
    let Apow = this.Ad;
    for (let k = 0; k < N; k += 1) {
      for (let i = 0; i < 6; i += 1) {
        for (let j = 0; j < 6; j += 1) {
          this.Phi[6 * k + i]![j] = Apow[i]![j]!;
        }
      }
      // x_{k+1} = A^{k+1} x0 + Σ A^{k-j} B u_j
      let Aterm = eye6();
      for (let j = k; j >= 0; j -= 1) {
        const AB = matMul(Aterm, this.Bd);
        for (let r = 0; r < 6; r += 1) {
          this.Gamma[6 * k + r]![2 * j] = AB[r]![0]!;
          this.Gamma[6 * k + r]![2 * j + 1] = AB[r]![1]!;
        }
        Aterm = matMul(Aterm, this.Ad);
      }
      Apow = matMul(Apow, this.Ad);
    }

    const Gt = transpose(this.Gamma);
    const QbarGamma = zeros(6 * N, 2 * N);
    for (let k = 0; k < N; k += 1) {
      const Qk = k === N - 1 ? this.Pterm : this.Q;
      const block = zeros(6, 2 * N);
      for (let i = 0; i < 6; i += 1) {
        for (let j = 0; j < 2 * N; j += 1) {
          block[i]![j] = this.Gamma[6 * k + i]![j]!;
        }
      }
      const Qb = matMul(Qk, block);
      for (let i = 0; i < 6; i += 1) {
        for (let j = 0; j < 2 * N; j += 1) {
          QbarGamma[6 * k + i]![j] = Qb[i]![j]!;
        }
      }
    }
    this.H = matMul(Gt, QbarGamma);
    for (let k = 0; k < N; k += 1) {
      this.H[2 * k]![2 * k]! += this.R[0]![0]!;
      this.H[2 * k]![2 * k + 1]! += this.R[0]![1]!;
      this.H[2 * k + 1]![2 * k]! += this.R[1]![0]!;
      this.H[2 * k + 1]![2 * k + 1]! += this.R[1]![1]!;
    }
    // Symmetrize / regularize
    for (let i = 0; i < 2 * N; i += 1) {
      this.H[i]![i]! += 1e-8;
    }
    this.warm = [];
  }
}

function eye6(): Mat {
  const I = zeros(6, 6);
  for (let i = 0; i < 6; i += 1) I[i]![i] = 1;
  return I;
}

function addVec(a: Vec, b: Vec): Vec {
  return a.map((v, i) => v + b[i]!);
}

function shiftPlan(plan: Vec): Vec {
  const out = cloneVec(plan);
  for (let i = 0; i < plan.length - 2; i += 1) {
    out[i] = plan[i + 2]!;
  }
  return out;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
