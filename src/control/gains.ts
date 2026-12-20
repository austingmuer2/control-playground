import type { PidGains } from "./pid";

export interface CascadeGains {
  x: PidGains;
  z: PidGains;
  theta: PidGains;
}

/** Tuned default gains for the textbook 0.5 kg planar quadrotor. */
export const DEFAULT_GAINS: CascadeGains = {
  x: { kp: 0.38, ki: 0.04, kd: 0.2 },
  z: { kp: 6.4, ki: 2.2, kd: 3.1 },
  theta: { kp: 0.72, ki: 0.05, kd: 0.07 },
};

export function cloneGains(gains: CascadeGains): CascadeGains {
  return {
    x: { ...gains.x },
    z: { ...gains.z },
    theta: { ...gains.theta },
  };
}
