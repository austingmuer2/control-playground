import { autoScalePid } from "./pidScale";
import { DEFAULT_LQR_WEIGHTS, type LqrWeights } from "../control/lqr";
import { DEFAULT_MPC_WEIGHTS, type MpcWeights } from "../control/mpc";
import type { CascadeGains } from "../control/gains";
import { DEFAULT_PARAMS } from "../sim/params";
import type { QuadParams } from "../sim/types";

export interface ScaledControllers {
  gains: CascadeGains;
  lqr: LqrWeights;
  mpc: MpcWeights;
}

/**
 * Keep trainer bandwidth on the 0.5 kg plant, then restore MPC cost
 * conditioning on heavier airframes. Large motor lag needs a slower MPC
 * update and milder Q so the delayed plant does not bang into tilt limits.
 */
export function scaleFlightControllers(params: QuadParams): ScaledControllers {
  const massScale = Math.max(0.2, params.mass / DEFAULT_PARAMS.mass);
  const laggyHeavy = params.mass > 4 && params.motorTau > 0.05;
  const qScale = laggyHeavy ? 36 : massScale <= 1.05 ? 1 : massScale ** 2;
  const lqrQ = laggyHeavy || massScale <= 1.05 ? 1 : Math.min(2, Math.sqrt(massScale));
  return {
    gains: autoScalePid(params),
    lqr: {
      qScale: lqrQ,
      rScale: DEFAULT_LQR_WEIGHTS.rScale,
      qiScale: laggyHeavy ? 1.8 : DEFAULT_LQR_WEIGHTS.qiScale,
    },
    mpc: {
      qScale,
      rScale: laggyHeavy ? 1.2 : DEFAULT_MPC_WEIGHTS.rScale,
      horizon: laggyHeavy ? 20 : DEFAULT_MPC_WEIGHTS.horizon,
      rateHz: laggyHeavy ? 20 : DEFAULT_MPC_WEIGHTS.rateHz,
    },
  };
}

export function stressHorizonScale(params: QuadParams): number {
  if (params.mass <= 4) return 1;
  const base = Math.min(2.4, 1 + params.mass / 35);
  return params.motorTau > 0.05 ? Math.min(2.8, base + 0.35) : base;
}

export function realisticEscTauS(propDiameterM: number): number {
  if (propDiameterM > 0.6) return 0.065;
  if (propDiameterM > 0.35) return 0.05;
  return 0.035;
}
