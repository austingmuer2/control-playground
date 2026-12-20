export type MotorSide = "left" | "right" | "none";

export interface FaultConfig {
  motorSide: MotorSide;
  /** Fractional thrust loss on the selected rotor, 0–0.8. */
  motorLoss: number;
  motorLag: boolean;
  /** Fractional drop of the thrust ceiling, 0–0.6. */
  batterySag: number;
  sensorLagMs: number;
  imuNoise: number;
  useEstimator: boolean;
  gpsDropout: boolean;
  gpsDropoutSeconds: number;
}

export const DEFAULT_FAULTS: FaultConfig = {
  motorSide: "none",
  motorLoss: 0,
  motorLag: false,
  batterySag: 0,
  sensorLagMs: 0,
  imuNoise: 0,
  useEstimator: true,
  gpsDropout: false,
  gpsDropoutSeconds: 1.2,
};

export function cloneFaults(faults: FaultConfig): FaultConfig {
  return { ...faults };
}

export function effectivenessFromFaults(faults: FaultConfig): { left: number; right: number } {
  const loss = Math.min(0.8, Math.max(0, faults.motorLoss));
  return {
    left: faults.motorSide === "left" ? 1 - loss : 1,
    right: faults.motorSide === "right" ? 1 - loss : 1,
  };
}

export function thrustCeilingScale(faults: FaultConfig): number {
  return Math.max(0.25, 1 - Math.min(0.6, Math.max(0, faults.batterySag)));
}
