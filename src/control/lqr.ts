import { clamp, cloneParams, DEFAULT_PARAMS, hoverThrustTotal } from "../sim/params";
import type { QuadParams, QuadState, Vec2 } from "../sim/types";
import { cloneMat, matVec, zeros, type Mat, type Vec } from "../math/linalg";
import { allocateAttitudePriority } from "./allocation";
import { solveDare } from "./dare";
import { augmentLqi, brysonWeights, hoverDiscrete } from "./linearize";
import type { ControlOutput, Controller, ControllerDiagnostics } from "./types";

export interface LqrWeights {
  qScale: number;
  rScale: number;
  qiScale: number;
}

export const DEFAULT_LQR_WEIGHTS: LqrWeights = {
  qScale: 1,
  rScale: 1,
  qiScale: 1,
};

function stateVec(state: QuadState): Vec {
  return [state.x, state.z, state.theta, state.vx, state.vz, state.omega];
}

/**
 * Discrete LQI around hover. Integral states on x and z reject steady wind.
 * Gains are recomputed from the live vehicle parameters via DARE.
 */
export class LqiController implements Controller {
  readonly id = "lqr" as const;
  readonly name = "LQR / LQI";
  private params: QuadParams;
  private weights: LqrWeights;
  private K: Mat = zeros(2, 8);
  private ix = 0;
  private iz = 0;
  private lastSaturated = false;
  private lastSolveMs = 0;
  private dtDesign: number;

  constructor(params: QuadParams = DEFAULT_PARAMS, dt = 1 / 240, weights: LqrWeights = DEFAULT_LQR_WEIGHTS) {
    this.params = cloneParams(params);
    this.weights = { ...weights };
    this.dtDesign = dt;
    this.redesign();
  }

  setWeights(weights: LqrWeights): void {
    this.weights = { ...weights };
    this.redesign();
  }

  getWeights(): LqrWeights {
    return { ...this.weights };
  }

  getGain(): Mat {
    return cloneMat(this.K);
  }

  setVehicleParams(params: QuadParams): void {
    this.params = cloneParams(params);
    this.redesign();
  }

  reset(_state?: QuadState, _ref?: Vec2): void {
    this.ix = 0;
    this.iz = 0;
    this.lastSaturated = false;
  }

  setReference(_ref: Vec2): void {
    // Keep integral trim across waypoints.
  }

  getIntegrators(): { x: number; z: number } {
    return { x: this.ix, z: this.iz };
  }

  diagnostics(): ControllerDiagnostics {
    return { solveMs: this.lastSolveMs, saturated: this.lastSaturated };
  }

  update(state: QuadState, reference: Vec2, dt: number): ControlOutput {
    const t0 = nowMs();
    const hover = hoverThrustTotal(this.params);
    this.ix += dt * (reference.x - state.x);
    this.iz += dt * (reference.z - state.z);
    const iMaxX = 2.5;
    const iMaxZ = 2.0;
    this.ix = clamp(this.ix, -iMaxX, iMaxX);
    this.iz = clamp(this.iz, -iMaxZ, iMaxZ);

    const xAug = [...stateVec(state), this.ix, this.iz];
    const xRef = [reference.x, reference.z, 0, 0, 0, 0, 0, 0];
    const err = xAug.map((v, i) => v - xRef[i]!);
    const uFb = matVec(this.K, err);
    let thrust = hover - uFb[0]!;
    let torque = -uFb[1]!;

    const tMin = 2 * this.params.minThrustPerRotor;
    const tMax = 2 * this.params.maxThrustPerRotor;
    const tauMax = this.params.armLength * this.params.maxThrustPerRotor;
    const thrustSat = clamp(thrust, tMin, tMax);
    const torqueSat = clamp(torque, -tauMax, tauMax);

    if (thrustSat !== thrust) {
      this.iz -= 0.35 * dt * (thrust - thrustSat);
    }
    if (torqueSat !== torque) {
      this.ix -= 0.15 * dt * Math.sign(torque - torqueSat);
    }
    thrust = thrustSat;
    torque = torqueSat;

    const allocated = allocateAttitudePriority(thrust, torque, this.params);
    this.lastSaturated = allocated.saturated || thrust !== thrustSat || torque !== torqueSat;
    this.lastSolveMs = nowMs() - t0;

    return {
      thrusts: allocated.thrusts,
      totalThrust: allocated.thrusts.left + allocated.thrusts.right,
      thetaDes: 0,
      thrustDes: thrust,
      torque,
      saturated: this.lastSaturated,
      solveMs: this.lastSolveMs,
    };
  }

  private redesign(): void {
    const t0 = nowMs();
    const model = hoverDiscrete(this.params, this.dtDesign);
    const aug = augmentLqi(model.Ad, model.Bd, this.dtDesign);
    const base = brysonWeights(this.params);
    const Q6 = base.Q.map((row) => row.map((v) => v * this.weights.qScale));
    const Q = zeros(8, 8);
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 6; j += 1) {
        Q[i]![j] = Q6[i]![j]!;
      }
    }
    Q[6]![6] = base.Qi[0]! * this.weights.qiScale;
    Q[7]![7] = base.Qi[1]! * this.weights.qiScale;
    const R = base.R.map((row) => row.map((v) => v * this.weights.rScale));
    // Tiny extra R jitter keeps S well-conditioned.
    R[0]![0]! += 1e-8;
    R[1]![1]! += 1e-8;
    const dare = solveDare(aug.Ad, aug.Bd, Q, R);
    this.K = dare.K;
    this.lastSolveMs = nowMs() - t0;
  }
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function lqrClosedLoopStable(params: QuadParams, dt = 1 / 240): boolean {
  const ctrl = new LqiController(params, dt);
  const K = ctrl.getGain();
  return K.every((row) => row.every((v) => Number.isFinite(v)));
}
