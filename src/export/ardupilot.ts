import type { AircraftLayout, Mat3, Vec3 } from "../cad/types";
import { fluToFrdPoint, fluToFrdTensor } from "./frames";
import type { ArduPilotMetadata, InertiaComponents, NormalizedDesign } from "./types";
import { BASELINE_LABEL } from "./types";
import { formatSi, roundSi } from "./units";

const GRAVITY = 9.80665;
const HOVER_MIN = 0.125;
const HOVER_MAX = 0.6875;

export function buildArduPilotExport(design: NormalizedDesign): {
  param: string;
  metadata: ArduPilotMetadata;
  warnings: string[];
} {
  const warnings: string[] = [];
  const inertiaFrd = fluToFrdTensor(design.inertiaFlu);
  const cgFrd = fluToFrdPoint(design.cgFlu);
  const rotorsFrd = design.rotorsFlu.map((rotor) => ({
    name: rotor.name,
    position: fluToFrdPoint(rotor.position),
    spin: rotor.spin,
  }));
  const frame = frameHints(design.layout, design.rotorsFlu);
  const hover = hoverThrottle(design, warnings);
  const vehicle = design.layout === "fixed-wing" || design.layout === "quadplane_vtol" || design.layout === "tailsitter_vtol"
    ? "ArduPlane"
    : "ArduCopter";

  const metadata: ArduPilotMetadata = {
    baseline_label: BASELINE_LABEL,
    review_before_flight: true,
    vehicle,
    layout: design.layout,
    frame_class: frame.frameClass,
    frame_type: frame.frameType,
    mass_kg: roundSi(design.massKg),
    hover_throttle_estimate: hover === null ? null : roundSi(hover),
    max_thrust_per_motor_n: design.maxThrustPerMotorN === null ? null : roundSi(design.maxThrustPerMotorN),
    rotor_count: design.rotorsFlu.length,
    cg_frd_m: roundVec(cgFrd),
    inertia_kg_m2: components(design.inertiaFlu),
    inertia_frd: components(inertiaFrd),
    rotors_frd: rotorsFrd.map((rotor) => ({ ...rotor, position: roundVec(rotor.position) })),
    coordinate_frames: { body: "FRD", nav: "NED", source: design.sourceFrame },
    units: { mass: "kg", length: "m", inertia: "kg*m^2" },
    notes: [
      "REVIEW BEFORE FLIGHT. These values are a conservative pre-SITL starting baseline, not a flight tune.",
      "Body frame FRD (x forward, y right, z down). Navigation frame NED.",
      "Source geometry was converted from " + design.sourceFrame + " into FRD for ArduPilot metadata.",
      "Battery capacity/voltage and failsafes are placeholders and must be replaced with the real pack.",
    ],
  };

  const lines = [
    "# REVIEW BEFORE FLIGHT",
    "# control-playground ArduPilot parameter stub",
    `# ${BASELINE_LABEL} — not a flight tune`,
    `# source: ${design.source}`,
    `# vehicle: ${vehicle}`,
    `# layout: ${design.layout}`,
    `# mass_kg: ${formatSi(design.massKg)}`,
    `# CG FRD m: ${formatSi(cgFrd.x)} ${formatSi(cgFrd.y)} ${formatSi(cgFrd.z)}`,
    `# inertia FRD kg*m^2 ixx=${formatSi(inertiaFrd[0][0])} iyy=${formatSi(inertiaFrd[1][1])} izz=${formatSi(inertiaFrd[2][2])} ixy=${formatSi(inertiaFrd[0][1])} ixz=${formatSi(inertiaFrd[0][2])} iyz=${formatSi(inertiaFrd[1][2])}`,
    "# coordinate frames: body FRD (x forward, y right, z down); navigation NED",
    "# FLU/ENU Gazebo values flip Y and Z relative to this FRD/NED metadata",
    "# battery and failsafe lines are placeholders",
    "",
  ];

  if (vehicle === "ArduCopter") {
    if (frame.frameClass !== null) lines.push(`FRAME_CLASS,${frame.frameClass}`);
    if (frame.frameType !== null) lines.push(`FRAME_TYPE,${frame.frameType}`);
    if (hover !== null) lines.push(`MOT_THST_HOVER,${formatSi(hover)}`);
    lines.push("MOT_HOVER_LEARN,2");
    lines.push("MOT_SPIN_ARM,0.10");
    lines.push("MOT_SPIN_MIN,0.15");
    lines.push("MOT_THST_EXPO,0.65");
  } else {
    lines.push("# ArduPlane / VTOL stub");
    if (design.layout !== "fixed-wing") {
      lines.push("Q_ENABLE,1");
      if (frame.frameClass !== null) lines.push(`Q_FRAME_CLASS,${frame.frameClass}`);
      if (frame.frameType !== null) lines.push(`Q_FRAME_TYPE,${frame.frameType}`);
      if (hover !== null) lines.push(`Q_M_THST_HOVER,${formatSi(hover)}`);
    }
  }

  lines.push(`SIM_MASS,${formatSi(design.massKg)}`);
  lines.push("BATT_MONITOR,4");
  lines.push("BATT_CAPACITY,5000");
  lines.push("BATT_LOW_VOLT,14.0");
  lines.push("BATT_CRT_VOLT,13.6");
  lines.push("BATT_FS_LOW_ACT,2");
  lines.push("BATT_FS_CRT_ACT,1");
  lines.push("FS_THR_ENABLE,1");
  lines.push("FS_GCS_ENABLE,1");
  lines.push("FS_EKF_ACTION,1");
  lines.push("");
  lines.push("# Rotor stations FRD m (name x y z spin)");
  for (const rotor of rotorsFrd) {
    lines.push(
      `# ${rotor.name} ${formatSi(rotor.position.x)} ${formatSi(rotor.position.y)} ${formatSi(rotor.position.z)} ${rotor.spin}`,
    );
  }
  lines.push("");

  return { param: `${lines.join("\n")}`, metadata, warnings };
}

function hoverThrottle(design: NormalizedDesign, warnings: string[]): number | null {
  if (design.maxThrustPerMotorN === null || design.rotorsFlu.length === 0) return null;
  const raw = (design.massKg * GRAVITY) / (design.rotorsFlu.length * design.maxThrustPerMotorN);
  if (raw >= 1) {
    throw new Error(`Aircraft cannot hover: hover thrust fraction ${formatSi(raw)} >= 1.0`);
  }
  if (raw < HOVER_MIN || raw > HOVER_MAX) {
    warnings.push(
      `Hover throttle estimate ${formatSi(raw)} is outside ArduPilot MOT_THST_HOVER range ${HOVER_MIN}-${HOVER_MAX}; value was clamped.`,
    );
  }
  return Math.min(HOVER_MAX, Math.max(HOVER_MIN, raw));
}

function frameHints(
  layout: AircraftLayout,
  rotors: NormalizedDesign["rotorsFlu"],
): { frameClass: number | null; frameType: number | null } {
  if (layout === "hexrotor") return { frameClass: 2, frameType: 1 };
  if (layout === "octorotor") return { frameClass: 3, frameType: 1 };
  if (layout === "quadrotor" || layout === "quadplane_vtol" || layout === "tailsitter_vtol") {
    return { frameClass: 1, frameType: detectQuadType(rotors) };
  }
  if (layout === "fixed-wing") return { frameClass: null, frameType: null };
  return { frameClass: rotors.length >= 4 ? 1 : 0, frameType: detectQuadType(rotors) };
}

function detectQuadType(rotors: NormalizedDesign["rotorsFlu"]): number {
  if (rotors.length < 4) return 1;
  const onAxis = rotors.filter((rotor) => Math.abs(rotor.position.x) < 1e-4 || Math.abs(rotor.position.y) < 1e-4);
  return onAxis.length >= 3 ? 0 : 1;
}

function components(inertia: Mat3): InertiaComponents {
  return {
    ixx: roundSi(inertia[0][0]),
    iyy: roundSi(inertia[1][1]),
    izz: roundSi(inertia[2][2]),
    ixy: roundSi(inertia[0][1]),
    ixz: roundSi(inertia[0][2]),
    iyz: roundSi(inertia[1][2]),
  };
}

function roundVec(point: Vec3): Vec3 {
  return { x: roundSi(point.x), y: roundSi(point.y), z: roundSi(point.z) };
}
