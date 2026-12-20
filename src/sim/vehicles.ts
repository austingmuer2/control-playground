import { cloneParams, DEFAULT_PARAMS } from "./params";
import type { QuadParams } from "./types";

export type VehiclePresetId = "agile" | "trainer" | "cargo" | "underpowered";

export interface VehiclePreset {
  id: VehiclePresetId;
  name: string;
  blurb: string;
  params: QuadParams;
}

export const VEHICLE_PRESETS: Record<VehiclePresetId, VehiclePreset> = {
  agile: {
    id: "agile",
    name: 'Agile 5" Quad',
    blurb: "Light, short arms, high TWR and attitude authority.",
    params: {
      mass: 0.28,
      inertia: 0.00085,
      armLength: 0.12,
      gravity: 9.81,
      maxThrustPerRotor: 6.2,
      minThrustPerRotor: 0,
      linearDrag: 0.08,
      angularDrag: 0.004,
      maxTilt: (32 * Math.PI) / 180,
      motorTau: 0.018,
    },
  },
  trainer: {
    id: "trainer",
    name: "Balanced Trainer",
    blurb: "Textbook 0.5 kg plant used by the v1 sandbox.",
    params: { ...DEFAULT_PARAMS },
  },
  cargo: {
    id: "cargo",
    name: "Heavy-Lift Cargo",
    blurb: "Higher mass and inertia; still enough thrust for hover margin.",
    params: {
      mass: 2.4,
      inertia: 0.038,
      armLength: 0.34,
      gravity: 9.81,
      maxThrustPerRotor: 22,
      minThrustPerRotor: 0,
      linearDrag: 0.28,
      angularDrag: 0.03,
      maxTilt: (20 * Math.PI) / 180,
      motorTau: 0.045,
    },
  },
  underpowered: {
    id: "underpowered",
    name: "Underpowered Payload Rig",
    blurb: "Hover TWR below 1.2 — chokepoints fail immediately.",
    params: {
      mass: 1.85,
      inertia: 0.022,
      armLength: 0.22,
      gravity: 9.81,
      maxThrustPerRotor: 8.4,
      minThrustPerRotor: 0,
      linearDrag: 0.2,
      angularDrag: 0.018,
      maxTilt: (18 * Math.PI) / 180,
      motorTau: 0.05,
    },
  },
};

export const VEHICLE_PRESET_IDS: VehiclePresetId[] = ["agile", "trainer", "cargo", "underpowered"];

export function cloneVehicleParams(id: VehiclePresetId): QuadParams {
  return cloneParams(VEHICLE_PRESETS[id].params);
}

export const VEHICLE_SLIDER_LIMITS = {
  mass: { min: 0.15, max: 3.2, step: 0.01 },
  armLength: { min: 0.08, max: 0.45, step: 0.005 },
  inertia: { min: 0.0004, max: 0.06, step: 0.0001 },
  maxThrustPerRotor: { min: 2, max: 30, step: 0.1 },
  motorTau: { min: 0, max: 0.12, step: 0.001 },
} as const;
