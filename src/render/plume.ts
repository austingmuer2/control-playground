import { clamp } from "../sim/params";

export interface PlumeSize {
  throttle: number;
  length: number;
  width: number;
}

/**
 * Scale thrust plumes by throttle fraction and the rendered rotor span so
 * a 1 kg mini-quad and a 40 kg VTOL draw the same visual size at the same throttle.
 */
export function thrustPlumeSize(thrustN: number, maxThrustPerRotor: number, rotorSpanPx: number): PlumeSize {
  const ceiling = Math.max(1e-6, maxThrustPerRotor);
  const throttle = clamp(thrustN / ceiling, 0, 1);
  const span = Math.max(1, rotorSpanPx);
  return {
    throttle,
    length: span * (0.85 + 2.15 * throttle),
    width: span * (0.28 + 0.34 * throttle),
  };
}
