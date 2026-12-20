import { clamp } from "../sim/params";
import type { QuadParams, RotorThrusts } from "../sim/types";

export interface AllocationResult {
  thrusts: RotorThrusts;
  totalThrust: number;
  torque: number;
  saturated: boolean;
  torquePreserved: boolean;
  collectiveTrimmed: boolean;
}

/**
 * Attitude-priority control allocation for a planar 2-rotor craft.
 *
 * Desired mapping:
 *   T_L = T/2 − τ/(2ℓ)
 *   T_R = T/2 + τ/(2ℓ)
 *
 * When a rotor would saturate, the differential (torque) is kept first and the
 * collective is shifted so both rotors stay inside [T_min, T_max]. Collective
 * is trimmed only after the requested torque is feasible.
 */
export function allocateAttitudePriority(
  thrustDes: number,
  torqueDes: number,
  params: QuadParams,
  effectiveness: { left: number; right: number } = { left: 1, right: 1 },
): AllocationResult {
  const tMin = params.minThrustPerRotor;
  const tMax = params.maxThrustPerRotor;
  const arm = Math.max(1e-6, params.armLength);

  const etaL = clamp(effectiveness.left, 0, 1);
  const etaR = clamp(effectiveness.right, 0, 1);

  // Commanded rotor thrusts that would produce the requested wrench if η = 1.
  // With effectiveness loss the plant applies η·T_cmd, so invert η when possible.
  const invL = etaL > 1e-4 ? 1 / etaL : 0;
  const invR = etaR > 1e-4 ? 1 / etaR : 0;

  let diff = torqueDes / (2 * arm);
  const maxDiff = 0.5 * (tMax - tMin);
  const torquePreserved = Math.abs(diff) <= maxDiff + 1e-12;
  diff = clamp(diff, -maxDiff, maxDiff);

  const cMin = tMin + Math.abs(diff);
  const cMax = tMax - Math.abs(diff);
  const cDes = thrustDes / 2;
  const collective = clamp(cDes, Math.min(cMin, cMax), Math.max(cMin, cMax));
  const collectiveTrimmed = Math.abs(collective - cDes) > 1e-9;

  let leftCmd = collective - diff;
  let rightCmd = collective + diff;

  leftCmd = clamp(leftCmd * (etaL > 1e-4 ? invL : 0), tMin, tMax);
  rightCmd = clamp(rightCmd * (etaR > 1e-4 ? invR : 0), tMin, tMax);

  // If one side is dead, put remaining authority on the live rotor and accept
  // the resulting torque; attitude cannot be fully recovered in 2-D motor-out.
  if (etaL <= 1e-4) {
    leftCmd = tMin;
    rightCmd = clamp(thrustDes, tMin, tMax);
  } else if (etaR <= 1e-4) {
    rightCmd = tMin;
    leftCmd = clamp(thrustDes, tMin, tMax);
  }

  const left = clamp(leftCmd, tMin, tMax);
  const right = clamp(rightCmd, tMin, tMax);
  const actualLeft = etaL * left;
  const actualRight = etaR * right;
  const saturated =
    left <= tMin + 1e-9 ||
    right <= tMin + 1e-9 ||
    left >= tMax - 1e-9 ||
    right >= tMax - 1e-9;

  return {
    thrusts: { left, right },
    totalThrust: actualLeft + actualRight,
    torque: arm * (actualRight - actualLeft),
    saturated,
    torquePreserved,
    collectiveTrimmed,
  };
}

/** Legacy proportional rescale used only by regression tests of the v1 mixer. */
export function allocateProportionalScale(
  thrustDes: number,
  torqueDes: number,
  params: QuadParams,
): RotorThrusts {
  const half = thrustDes / 2;
  const diff = torqueDes / (2 * params.armLength);
  let left = clamp(half - diff, params.minThrustPerRotor, params.maxThrustPerRotor);
  let right = clamp(half + diff, params.minThrustPerRotor, params.maxThrustPerRotor);
  const allocated = left + right;
  if (allocated > 0 && Math.abs(allocated - thrustDes) > 1e-9) {
    const scale = thrustDes / allocated;
    left = clamp(left * scale, params.minThrustPerRotor, params.maxThrustPerRotor);
    right = clamp(right * scale, params.minThrustPerRotor, params.maxThrustPerRotor);
  }
  return { left, right };
}
