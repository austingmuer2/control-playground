import { cloneGains, DEFAULT_GAINS, type CascadeGains } from "../control/gains";
import { DEFAULT_PARAMS } from "../sim/params";
import type { QuadParams } from "../sim/types";

/**
 * Scale the textbook trainer PID gains to the current airframe.
 * Altitude gains follow mass, attitude gains follow inertia, and the
 * horizontal loop stays near the trainer bandwidth because it commands tilt.
 */
export function autoScalePid(params: QuadParams): CascadeGains {
  const massScale = params.mass / DEFAULT_PARAMS.mass;
  const inertiaScale = params.inertia / DEFAULT_PARAMS.inertia;
  const armScale = DEFAULT_PARAMS.armLength / Math.max(0.05, params.armLength);
  const gains = cloneGains(DEFAULT_GAINS);

  gains.z.kp = DEFAULT_GAINS.z.kp * massScale;
  gains.z.ki = DEFAULT_GAINS.z.ki * massScale;
  gains.z.kd = DEFAULT_GAINS.z.kd * massScale;

  gains.theta.kp = DEFAULT_GAINS.theta.kp * inertiaScale * armScale;
  gains.theta.ki = DEFAULT_GAINS.theta.ki * inertiaScale;
  gains.theta.kd = DEFAULT_GAINS.theta.kd * inertiaScale * armScale;

  const twr = (2 * params.maxThrustPerRotor) / (params.mass * params.gravity);
  const authority = Math.min(1.15, Math.max(0.7, twr / 3.06));
  gains.x.kp = DEFAULT_GAINS.x.kp * authority;
  gains.x.ki = DEFAULT_GAINS.x.ki * authority;
  gains.x.kd = DEFAULT_GAINS.x.kd * authority;

  // Extra derivative restores phase margin when ESC/rotor lag is well above the trainer.
  const lagBoost = 1 + Math.max(0, params.motorTau - 0.04) * 13;
  gains.x.kd *= lagBoost;
  gains.z.kd *= lagBoost;
  gains.theta.kd *= lagBoost;

  return gains;
}

export function gainsDiffer(a: CascadeGains, b: CascadeGains, tol = 1e-4): boolean {
  const loops: Array<keyof CascadeGains> = ["x", "z", "theta"];
  return loops.some(
    (loop) =>
      Math.abs(a[loop].kp - b[loop].kp) > tol ||
      Math.abs(a[loop].ki - b[loop].ki) > tol ||
      Math.abs(a[loop].kd - b[loop].kd) > tol,
  );
}
