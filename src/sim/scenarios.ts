import { cloneFaults, DEFAULT_FAULTS, type FaultConfig } from "./faults";
import { cloneVehicleParams, type VehiclePresetId } from "./vehicles";
import type { QuadParams } from "./types";
import type { ControllerId } from "../control/types";

export type ScenarioId = "free" | "crosswind" | "payload-sag" | "motor-loss" | "sensor-gps";

export interface ScenarioPreset {
  id: ScenarioId;
  name: string;
  blurb: string;
  vehicle: VehiclePresetId;
  params?: Partial<QuadParams>;
  faults: FaultConfig;
  steadyWind?: { fx: number; fz: number };
  turbulence?: number;
  storm?: boolean;
  target?: { x: number; z: number };
  controllers: ControllerId[];
}

export const SCENARIOS: Record<ScenarioId, ScenarioPreset> = {
  free: {
    id: "free",
    name: "Free flight",
    blurb: "Default trainer, no faults.",
    vehicle: "trainer",
    faults: cloneFaults(DEFAULT_FAULTS),
    controllers: ["pid", "lqr", "mpc"],
  },
  crosswind: {
    id: "crosswind",
    name: "Crosswind Gust Storm",
    blurb: "Repeating gusts plus turbulence. Watch integral action earn its keep.",
    vehicle: "trainer",
    faults: cloneFaults(DEFAULT_FAULTS),
    steadyWind: { fx: 1.1, fz: 0 },
    turbulence: 0.55,
    storm: true,
    target: { x: 1.6, z: 3.1 },
    controllers: ["pid", "lqr", "mpc"],
  },
  "payload-sag": {
    id: "payload-sag",
    name: "Heavy Payload + Battery Sag",
    blurb: "Cargo mass with a sagging thrust ceiling.",
    vehicle: "cargo",
    faults: { ...cloneFaults(DEFAULT_FAULTS), batterySag: 0.28, motorLag: true },
    target: { x: 1.2, z: 3.4 },
    controllers: ["pid", "lqr", "mpc"],
  },
  "motor-loss": {
    id: "motor-loss",
    name: "35% Motor Loss Recovery",
    blurb: "Right rotor loses 35% effectiveness mid-hover.",
    vehicle: "trainer",
    faults: { ...cloneFaults(DEFAULT_FAULTS), motorSide: "right", motorLoss: 0.35, motorLag: true },
    target: { x: 0.8, z: 2.8 },
    controllers: ["pid", "lqr", "mpc"],
  },
  "sensor-gps": {
    id: "sensor-gps",
    name: "100ms Sensor Lag + GPS Dropout",
    blurb: "Delayed noisy IMU and a frozen GPS fix. Estimator must dead-reckon.",
    vehicle: "trainer",
    faults: {
      ...cloneFaults(DEFAULT_FAULTS),
      sensorLagMs: 100,
      imuNoise: 0.025,
      useEstimator: true,
      gpsDropout: true,
      gpsDropoutSeconds: 1.6,
    },
    target: { x: -1.3, z: 3.0 },
    controllers: ["pid", "lqr", "mpc"],
  },
};

export const SCENARIO_IDS: ScenarioId[] = ["free", "crosswind", "payload-sag", "motor-loss", "sensor-gps"];

export function scenarioParams(preset: ScenarioPreset): QuadParams {
  return { ...cloneVehicleParams(preset.vehicle), ...preset.params };
}
