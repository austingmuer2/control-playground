import { effectivenessFromFaults, thrustCeilingScale, type FaultConfig } from "../sim/faults";
import type { QuadParams } from "../sim/types";

export type CheckStatus = "pass" | "warn" | "fail";

export interface ChokepointCheck {
  id: string;
  label: string;
  status: CheckStatus;
  value: string;
  detail: string;
}

export interface LiveSaturationStats {
  saturatedFraction: number;
  headroom: number;
}

export interface ChokepointReport {
  hoverTwr: number;
  peakTiltDeg: number;
  lateralAccel: number;
  angularAccel: number;
  checks: ChokepointCheck[];
}

function band(value: number, failBelow: number, warnBelow: number): CheckStatus {
  if (value < failBelow) return "fail";
  if (value < warnBelow) return "warn";
  return "pass";
}

export function hoverTwr(params: QuadParams, faults?: FaultConfig): number {
  const scale = faults ? thrustCeilingScale(faults) : 1;
  const eta = faults ? effectivenessFromFaults(faults) : { left: 1, right: 1 };
  const maxThrust = params.maxThrustPerRotor * scale * (eta.left + eta.right);
  return maxThrust / (params.mass * params.gravity);
}

export function computeChokepoints(
  params: QuadParams,
  faults: FaultConfig,
  live: LiveSaturationStats,
): ChokepointReport {
  const twr = hoverTwr(params, faults);
  const scale = thrustCeilingScale(faults);
  const tMax = 2 * params.maxThrustPerRotor * scale;
  const weight = params.mass * params.gravity;
  const maxTilt = params.maxTilt;
  // Max sustainable lateral accel: limited by tilt clamp and leftover thrust after hover.
  const thrustLimitedTilt = Math.acos(Math.min(1, weight / Math.max(weight, tMax)));
  const usableTilt = Math.min(maxTilt, Number.isFinite(thrustLimitedTilt) ? thrustLimitedTilt : 0);
  const lateralAccel = (tMax / params.mass) * Math.sin(usableTilt);
  const tauMax = params.armLength * params.maxThrustPerRotor * scale;
  const angularAccel = tauMax / Math.max(1e-9, params.inertia);

  const eta = effectivenessFromFaults(faults);
  const remaining = params.maxThrustPerRotor * scale * (eta.left + eta.right);
  const hoverOk = remaining >= weight * 1.02;
  const torquePossible =
    eta.left > 0.05 && eta.right > 0.05
      ? params.armLength * params.maxThrustPerRotor * scale * Math.min(eta.left, eta.right)
      : 0;
  const attitudeOk = torquePossible > 0.02;

  const checks: ChokepointCheck[] = [
    {
      id: "twr",
      label: "Hover TWR",
      status: band(twr, 1.2, 1.6),
      value: twr.toFixed(2),
      detail: twr < 1.2 ? "Cannot sustain hover with margin" : twr < 1.6 ? "Thin hover margin" : "Healthy hover margin",
    },
    {
      id: "lat",
      label: "Peak tilt / lateral accel",
      status: lateralAccel < 1.5 ? "fail" : lateralAccel < 3.0 ? "warn" : "pass",
      value: `${((usableTilt * 180) / Math.PI).toFixed(1)}° · ${lateralAccel.toFixed(2)} m/s²`,
      detail: "Max sustainable lateral acceleration under the thrust ceiling",
    },
    {
      id: "att",
      label: "Attitude authority",
      status: angularAccel < 40 ? "fail" : angularAccel < 90 ? "warn" : "pass",
      value: `${angularAccel.toFixed(0)} rad/s²`,
      detail: "τ_max / I",
    },
    {
      id: "sat",
      label: "Actuator headroom",
      status: live.headroom < 0.05 || live.saturatedFraction > 0.35 ? "fail" : live.headroom < 0.15 || live.saturatedFraction > 0.12 ? "warn" : "pass",
      value: `${(live.headroom * 100).toFixed(0)}% free · ${(live.saturatedFraction * 100).toFixed(0)}% sat`,
      detail: "Live saturation duty and remaining rotor headroom",
    },
    {
      id: "motor",
      label: "Motor-loss margin",
      status: hoverOk && attitudeOk ? "pass" : hoverOk || attitudeOk ? "warn" : "fail",
      value: hoverOk && attitudeOk ? "recoverable" : hoverOk ? "hover only" : "cannot hover",
      detail: "Whether remaining thrust/torque can hold hover and attitude under the active fault",
    },
  ];

  return {
    hoverTwr: twr,
    peakTiltDeg: (usableTilt * 180) / Math.PI,
    lateralAccel,
    angularAccel,
    checks,
  };
}
