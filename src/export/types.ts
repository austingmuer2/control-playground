import type { AircraftLayout, CadAnalysis, Mat3, RotorStation, Vec3 } from "../cad/types";

export type ExportFormat = "ardupilot-params" | "gazebo-sdf" | "all";
export type ValidationStatus = "pass" | "warn" | "fail";
export type ExportFrame = "flu" | "enu" | "frd" | "ned" | "z-up" | "y-up";
export type MassUnit = "kg" | "g";
export type InertiaUnit = "kg*m^2" | "kg*mm^2" | "g*mm^2" | "kg*cm^2";
export type LengthUnit = "mm" | "cm" | "m" | "in";

export interface ExportUnits {
  length?: LengthUnit;
  mass?: MassUnit;
  inertia?: InertiaUnit;
}

export interface ExportRotor {
  name: string;
  position: Vec3;
  spin?: 1 | -1 | "cw" | "ccw" | string | number;
}

export interface ExportDesign {
  massKg?: number;
  cg?: Vec3;
  inertiaCg?: Mat3;
  rotors?: ExportRotor[];
  layout?: AircraftLayout;
  frame?: ExportFrame;
  units?: ExportUnits;
  maxThrustPerMotorN?: number;
  propDiameterM?: number;
  source?: string;
}

export interface ExportInput {
  format: ExportFormat;
  design?: ExportDesign | Record<string, unknown>;
  analysis?: CadAnalysis | Record<string, unknown>;
}

export interface NormalizedDesign {
  massKg: number;
  cgFlu: Vec3;
  inertiaFlu: Mat3;
  rotorsFlu: RotorStation[];
  layout: AircraftLayout;
  maxThrustPerMotorN: number | null;
  propDiameterM: number | null;
  source: string;
  sourceFrame: ExportFrame;
  warnings: string[];
}

export interface InertiaComponents {
  ixx: number;
  iyy: number;
  izz: number;
  ixy: number;
  ixz: number;
  iyz: number;
}

export interface ArduPilotMetadata {
  baseline_label: string;
  review_before_flight: true;
  vehicle: "ArduCopter" | "ArduPlane";
  layout: AircraftLayout;
  frame_class: number | null;
  frame_type: number | null;
  mass_kg: number;
  hover_throttle_estimate: number | null;
  max_thrust_per_motor_n: number | null;
  rotor_count: number;
  cg_frd_m: Vec3;
  inertia_kg_m2: InertiaComponents;
  inertia_frd: InertiaComponents;
  rotors_frd: Array<{ name: string; position: Vec3; spin: 1 | -1 }>;
  coordinate_frames: {
    body: "FRD";
    nav: "NED";
    source: ExportFrame;
  };
  units: { mass: "kg"; length: "m"; inertia: "kg*m^2" };
  notes: string[];
}

export interface ExportResult {
  ok: boolean;
  validation_status: ValidationStatus;
  format: ExportFormat;
  baseline_label: string;
  source: string;
  warnings: string[];
  errors: string[];
  coordinate_frames: {
    gazebo_body: "FLU";
    gazebo_world: "ENU";
    ardupilot_body: "FRD";
    ardupilot_nav: "NED";
    source: ExportFrame | "unknown";
  };
  units: { mass: "kg"; length: "m"; inertia: "kg*m^2" };
  ardupilot?: {
    param: string;
    metadata: ArduPilotMetadata;
  };
  gazebo?: {
    sdf: string;
    units: { mass: "kg"; length: "m"; inertia: "kg*m^2" };
    coordinate_frame: { body: "FLU"; world: "ENU" };
  };
  files?: Record<string, string>;
}

export const BASELINE_LABEL = "pre-SITL starting baseline";
export const SI_UNITS = { mass: "kg", length: "m", inertia: "kg*m^2" } as const;
