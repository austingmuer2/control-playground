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
 * conditioning on heavier airframes. MPC H scales with 1/m² because B
 * contains 1/m; Q must rise with mass² or the QP under-commands thrust.
 */
export function scaleFlightControllers(params: QuadParams): ScaledControllers {
  const massScale = Math.max(0.2, params.mass / DEFAULT_PARAMS.mass);
  const inertiaScale = Math.max(0.2, params.inertia / DEFAULT_PARAMS.inertia);
  const qScale = massScale <= 1.05 ? 1 : massScale ** 2;
  const lqrQ = massScale <= 1.05 ? 1 : Math.min(4, Math.sqrt(massScale));
  void inertiaScale;
  return {
    gains: autoScalePid(params),
    lqr: {
      qScale: lqrQ,
      rScale: DEFAULT_LQR_WEIGHTS.rScale,
      qiScale: DEFAULT_LQR_WEIGHTS.qiScale,
    },
    mpc: {
      qScale,
      rScale: DEFAULT_MPC_WEIGHTS.rScale,
      horizon: DEFAULT_MPC_WEIGHTS.horizon,
      rateHz: DEFAULT_MPC_WEIGHTS.rateHz,
    },
  };
}

export function stressHorizonScale(params: QuadParams): number {
  if (params.mass <= 4) return 1;
  return Math.min(2.4, 1 + params.mass / 35);
}
