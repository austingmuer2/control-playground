export type LengthUnit = "mm" | "cm" | "m" | "in";
export type CoordinateFrame = "z-up" | "y-up";
export type AircraftLayout =
  | "quadrotor"
  | "hexrotor"
  | "octorotor"
  | "quadplane_vtol"
  | "tailsitter_vtol"
  | "fixed-wing"
  | "unknown";

export type PartRole =
  | "motor"
  | "prop"
  | "wing"
  | "pusher"
  | "tail"
  | "flap"
  | "aileron"
  | "battery"
  | "payload"
  | "leg"
  | "pod"
  | "body"
  | "other";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Mat3 = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];

export interface BBox {
  min: Vec3;
  max: Vec3;
}

export interface TriangleMesh {
  name: string;
  positions: Float64Array;
  indices: Uint32Array;
}

export interface MassProperties {
  volumeM3: number;
  signedVolumeM3: number;
  surfaceAreaM2: number;
  centroid: Vec3;
  inertiaOrigin: Mat3;
  inertiaCg: Mat3;
}

export interface CadPart {
  name: string;
  role: PartRole;
  triangleCount: number;
  boundingBox: BBox;
  surfaceAreaM2: number;
  signedVolumeM3: number;
  volumeM3: number;
  centroid: Vec3;
  inertiaCg: Mat3;
  massKg: number;
  horizontalDiameterM?: number;
}

export interface RotorStation {
  name: string;
  position: Vec3;
  spin: 1 | -1;
}

export interface MassOverrideSpec {
  totalMassKg?: number;
  partMasses?: Record<string, number>;
  partMassPatterns?: Array<{ pattern: string; massKg: number }>;
  maxThrustPerMotorN?: number;
  propDiameterM?: number;
  escTauS?: number;
  pusherMaxThrustN?: number;
  wingCLMax?: number;
  payloadPartNames?: string[];
}

export interface CadAnalyzeOptions {
  units?: LengthUnit;
  frame?: CoordinateFrame;
  spec?: MassOverrideSpec;
}

export interface CadError {
  ok: false;
  error: string;
  code: "IPT_PROPRIETARY" | "UNSUPPORTED_FORMAT" | "PARSE_FAILED" | "EMPTY_MESH" | "FILE_NOT_FOUND";
  hint?: string;
  exportSteps?: string[];
}

export interface CadAnalysis {
  ok: true;
  source: string;
  format: "step" | "stl" | "obj" | "glb";
  unitsDetected: LengthUnit;
  unitsSource: "explicit" | "heuristic" | "step-occt-mm";
  outputUnits: {
    length: "m";
    mass: "kg";
    inertia: "kg·m²";
  };
  unitsNote: string;
  frame: CoordinateFrame;
  layout: AircraftLayout;
  layoutEvidence: string[];
  parts: CadPart[];
  assembly: {
    massKg: number;
    volumeM3: number;
    centroid: Vec3;
    inertiaCg: Mat3;
    boundingBox: BBox;
    uniformDensity: boolean;
    densityKgM3: number | null;
  };
  rotors: RotorStation[];
  propulsion: {
    maxThrustPerMotorN: number;
    propDiameterM: number;
    propDiameterSource: "spec" | "cad" | "default";
    escTauS: number;
    pusherMaxThrustN: number;
    wingCLMax: number;
  };
  warnings: string[];
  unmatchedPartMassKeys: string[];
  payloadPartNames?: string[];
  stability?: StabilityReport | null;
  clearance?: ClearanceReport | null;
}

export type TailLayoutKind = "conventional" | "canard" | "tandem" | "flying-wing" | "unknown";

export interface StabilityAssumptions {
  wingAcMacFraction: number;
  tailLiftSlopeRatio: number;
  downwashGradient: number;
  tailEfficiency: number;
  canardEffectiveness: number;
  npUncertaintyMacPct: number;
  notes: string[];
}

export interface StabilityReport {
  applicable: boolean;
  layout: AircraftLayout;
  longitudinalAxis: "x" | "y" | "z";
  macM: number;
  wingLeX: number;
  wingAcX: number;
  wingAreaM2: number;
  tailAreaM2: number;
  tailLeverArmM: number;
  tailVolume: number;
  tailLayout: TailLayoutKind;
  neutralPointX: number;
  loadedCgX: number;
  emptyCgX: number;
  loadedCgMacPct: number;
  emptyCgMacPct: number;
  neutralPointMacPct: number;
  loadedStaticMarginPct: number;
  emptyStaticMarginPct: number;
  payloadMassKg: number;
  payloadPartNames: string[];
  assumptions: StabilityAssumptions;
  notes: string[];
}

export interface RotorClearance {
  name: string;
  center: Vec3;
  propDiameterM: number;
  hubExclusionRadiusM: number;
  minHorizontalClearanceM: number;
  minClearance3dM: number;
  nearestPart: string | null;
  maxSafePropDiameterM: number;
}

export interface ClearanceReport {
  applicable: boolean;
  rotors: RotorClearance[];
  minPropAirframeClearanceM: number | null;
  maxSafePropDiameterM: number | null;
  pusherGroundClearanceM: number | null;
  groundZM: number;
  notes: string[];
}

export type CadAnalyzeResult = CadAnalysis | CadError;
