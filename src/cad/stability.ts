import { planformArea } from "../analysis/vtol";
import type {
  AircraftLayout,
  CadAnalysis,
  CadPart,
  MassOverrideSpec,
  StabilityAssumptions,
  StabilityReport,
  TailLayoutKind,
  Vec3,
} from "./types";

const PAYLOAD_NAME = /payload|cargo|gimbal|camera|sensor/i;
const TAIL_NAME = /tail|stabilizer|hstab|elevator|canard/i;
const TAIL_FITTING_NAME = /tail[_-]?fit/i;
const WING_ROLES = new Set(["wing", "aileron", "flap"]);

type LongAxis = "x" | "y" | "z";

const ASSUMPTIONS: StabilityAssumptions = {
  wingAcMacFraction: 0.25,
  tailLiftSlopeRatio: 0.9,
  downwashGradient: 0.35,
  tailEfficiency: 0.9,
  canardEffectiveness: 0.85,
  npUncertaintyMacPct: 5,
  notes: [
    "Wing aerodynamic center is taken at 25% MAC from the detected leading edge.",
    "Conventional aft-tail NP uses h_n = h_ac + η_t (a_t/a_w) (1 − dε/dα) V_H.",
    "Canard layouts move the NP forward: h_n = h_ac − k_c V_C.",
    "Tandem / twin-wing NP is the effectiveness-weighted AC of both wings.",
    "Neutral-point uncertainty band is ±5% MAC because CAD boxes are not a full aero model.",
  ],
};

export function isPayloadPart(part: CadPart, payloadPartNames: string[] = []): boolean {
  if (part.role === "payload") return true;
  if (PAYLOAD_NAME.test(part.name)) return true;
  const lower = part.name.toLowerCase();
  return payloadPartNames.some((name) => name.toLowerCase() === lower);
}

export function isWingedLayout(layout: AircraftLayout): boolean {
  return layout === "quadplane_vtol" || layout === "tailsitter_vtol" || layout === "fixed-wing";
}

export function analyzeStability(
  cad: CadAnalysis,
  spec?: MassOverrideSpec,
): StabilityReport | null {
  const payloadPartNames = spec?.payloadPartNames ?? cad.payloadPartNames ?? [];
  if (!isWingedLayout(cad.layout) && !cad.parts.some((part) => WING_ROLES.has(part.role))) {
    return null;
  }
  const wingParts = cad.parts.filter((part) => WING_ROLES.has(part.role));
  const rawTailParts = cad.parts.filter((part) => part.role === "tail" || TAIL_NAME.test(part.name));
  if (wingParts.length === 0) {
    return emptyReport(cad.layout, ["No wing parts were detected; static pitch margin skipped."]);
  }

  const axis = longitudinalAxis(cad.layout, wingParts, rawTailParts);
  const tailParts = liftingTailParts(rawTailParts, axis);
  const wing = combineSurfaces(wingParts, axis, tailParts);
  const macM = Math.max(1e-4, wing.macM);
  const aftSign = wing.aftSign;
  const wingAcX = wing.le + aftSign * ASSUMPTIONS.wingAcMacFraction * macM;
  const notes: string[] = [
    `Longitudinal axis is CAD ${axis.toUpperCase()}; reported X values are coordinates on that axis.`,
    `MAC ${macM.toFixed(3)} m, LE ${wing.le.toFixed(3)} m, AC ${wingAcX.toFixed(3)} m.`,
  ];

  const tail = tailParts.length > 0 ? combineTailSurfaces(tailParts, axis, aftSign) : null;
  const tandem = detectTandem(wingParts, axis, macM);
  let tailLayout: TailLayoutKind = "flying-wing";
  let tailAreaM2 = 0;
  let tailLeverArmM = 0;
  let tailVolume = 0;
  let neutralPointX = wingAcX;

  if (tandem) {
    tailLayout = "tandem";
    const rear = tandem.rear;
    tailAreaM2 = rear.areaM2;
    tailLeverArmM = Math.abs(rear.ac - wingAcX);
    tailVolume = (tailAreaM2 * tailLeverArmM) / Math.max(1e-6, wing.areaM2 * macM);
    const rearEta = 0.72;
    neutralPointX =
      (wing.areaM2 * wingAcX + rearEta * rear.areaM2 * rear.ac) / Math.max(1e-6, wing.areaM2 + rearEta * rear.areaM2);
    notes.push(
      `Tandem/twin-wing NP from effectiveness-weighted ACs (rear η=${rearEta.toFixed(2)} from downwash).`,
    );
  } else if (tail) {
    tailAreaM2 = tail.areaM2;
    const tailAcX = tail.le + aftSign * ASSUMPTIONS.wingAcMacFraction * tail.macM;
    tailLeverArmM = Math.abs(tailAcX - wingAcX);
    tailVolume = (tailAreaM2 * tailLeverArmM) / Math.max(1e-6, wing.areaM2 * macM);
    notes.push(
      `Effective horizontal tail area ${tailAreaM2.toFixed(3)} m² after V-tail/dihedral projection and fitting rejection.`,
    );
    const tailIsAft = aftSign * (tailAcX - wingAcX) > 0;
    if (tailIsAft) {
      tailLayout = "conventional";
      const k =
        ASSUMPTIONS.tailEfficiency *
        ASSUMPTIONS.tailLiftSlopeRatio *
        (1 - ASSUMPTIONS.downwashGradient);
      neutralPointX = wingAcX + aftSign * k * tailVolume * macM;
      notes.push(
        `Conventional aft tail: V_H=${tailVolume.toFixed(3)}, NP shift ${ (k * tailVolume * macM).toFixed(3)} m aft of wing AC.`,
      );
    } else {
      tailLayout = "canard";
      neutralPointX = wingAcX - aftSign * ASSUMPTIONS.canardEffectiveness * tailVolume * macM;
      notes.push(
        `Canard layout: V_C=${tailVolume.toFixed(3)}; NP moves toward the canard by ${(ASSUMPTIONS.canardEffectiveness * tailVolume * macM).toFixed(3)} m.`,
      );
    }
  } else {
    notes.push("No tail/stabilizer detected; NP assumed at the wing aerodynamic center (flying wing).");
  }

  const loadedCg = cad.assembly.centroid;
  const emptyParts = cad.parts.filter((part) => !isPayloadPart(part, payloadPartNames));
  const emptyCg = centroidOf(emptyParts.length > 0 ? emptyParts : cad.parts);
  const loadedCgX = axisCoord(loadedCg, axis);
  const emptyCgX = axisCoord(emptyCg, axis);
  const payloadMassKg = cad.parts
    .filter((part) => isPayloadPart(part, payloadPartNames))
    .reduce((sum, part) => sum + part.massKg, 0);

  const loadedStaticMarginPct = staticMarginPct(neutralPointX, loadedCgX, macM, aftSign);
  const emptyStaticMarginPct = staticMarginPct(neutralPointX, emptyCgX, macM, aftSign);
  const loadedCgMacPct = cgMacPct(loadedCgX, wing.le, macM, aftSign);
  const emptyCgMacPct = cgMacPct(emptyCgX, wing.le, macM, aftSign);
  const neutralPointMacPct = cgMacPct(neutralPointX, wing.le, macM, aftSign);

  notes.push(
    `Loaded CG ${loadedCgX.toFixed(3)} m (${loadedCgMacPct.toFixed(1)}% MAC), empty CG ${emptyCgX.toFixed(3)} m (${emptyCgMacPct.toFixed(1)}% MAC).`,
  );
  notes.push(
    `Static margin loaded ${loadedStaticMarginPct.toFixed(1)}% MAC, empty ${emptyStaticMarginPct.toFixed(1)}% MAC; NP uncertainty ±${ASSUMPTIONS.npUncertaintyMacPct}% MAC.`,
  );

  return {
    applicable: true,
    layout: cad.layout,
    longitudinalAxis: axis,
    macM,
    wingLeX: wing.le,
    wingAcX,
    wingAreaM2: wing.areaM2,
    tailAreaM2,
    tailLeverArmM,
    tailVolume,
    tailLayout,
    neutralPointX,
    loadedCgX,
    emptyCgX,
    loadedCgMacPct,
    emptyCgMacPct,
    neutralPointMacPct,
    loadedStaticMarginPct,
    emptyStaticMarginPct,
    payloadMassKg,
    payloadPartNames: cad.parts.filter((part) => isPayloadPart(part, payloadPartNames)).map((part) => part.name),
    assumptions: ASSUMPTIONS,
    notes,
  };
}

export function stabilitySeverity(
  report: StabilityReport,
): { loaded: "pass" | "warn" | "fail"; empty: "pass" | "warn" | "fail" } {
  return {
    loaded: marginGrade(report.loadedStaticMarginPct),
    empty: marginGrade(report.emptyStaticMarginPct),
  };
}

export function marginGrade(marginPct: number): "pass" | "warn" | "fail" {
  if (marginPct <= 0) return "fail";
  if (marginPct < 5 || marginPct > 35) return "warn";
  return "pass";
}

export interface CgShiftSuggestion {
  deltaXM: number;
  deltaXCm: number;
  targetMarginPct: number;
  reason: string;
}

export function recommendCgShift(report: StabilityReport): CgShiftSuggestion | null {
  const worst = Math.min(report.loadedStaticMarginPct, report.emptyStaticMarginPct);
  const heaviest = Math.max(report.loadedStaticMarginPct, report.emptyStaticMarginPct);
  if (worst >= 5 && heaviest <= 35) return null;
  const target = worst < 5 ? 10 : 20;
  const current = worst < 5 ? worst : heaviest;
  const deltaMac = (target - current) / 100;
  // Positive static margin means CG is ahead of NP. Increasing margin moves CG toward the nose.
  const aftSign: 1 | -1 = report.longitudinalAxis === "z" ? -1 : report.neutralPointX >= report.wingLeX ? 1 : -1;
  const noseSign = -aftSign;
  // Too little margin: move CG toward the nose. Too much: move CG aft.
  const delta = (worst < 5 ? noseSign : aftSign) * Math.abs(deltaMac) * report.macM;
  return {
    deltaXM: delta,
    deltaXCm: delta * 100,
    targetMarginPct: target,
    reason:
      worst <= 0
        ? "Pitch-unstable: CG is at or behind the neutral point."
        : worst < 5
          ? "Static margin is below 5% MAC."
          : "Static margin is above 35% MAC (excessively nose-heavy).",
  };
}

export interface BaySwapResult {
  possible: boolean;
  batteryName: string | null;
  payloadName: string | null;
  swappedLoadedCgX: number | null;
  swappedLoadedMarginPct: number | null;
  swappedEmptyMarginPct: number | null;
  fixesMargin: boolean;
  detail: string;
}

export function evaluateBaySwap(cad: CadAnalysis, report: StabilityReport): BaySwapResult {
  const batteries = cad.parts.filter((part) => part.role === "battery" || /batt/i.test(part.name));
  const payloads = cad.parts.filter((part) => isPayloadPart(part, cad.payloadPartNames));
  if (batteries.length === 0 || payloads.length === 0) {
    return {
      possible: false,
      batteryName: null,
      payloadName: null,
      swappedLoadedCgX: null,
      swappedLoadedMarginPct: null,
      swappedEmptyMarginPct: null,
      fixesMargin: false,
      detail: "Battery and payload parts are not both present, so a bay swap cannot be evaluated.",
    };
  }
  const battery = massCentroid(batteries);
  const payload = massCentroid(payloads);
  const axis = report.longitudinalAxis;
  const xB = axisCoord(battery.centroid, axis);
  const xP = axisCoord(payload.centroid, axis);
  const mass = Math.max(1e-6, cad.assembly.massKg);
  const delta =
    (battery.massKg * (xP - xB) + payload.massKg * (xB - xP)) / mass;
  const swappedLoadedCgX = report.loadedCgX + delta;
  const aftSign: 1 | -1 = report.longitudinalAxis === "z" ? -1 : report.neutralPointX >= report.wingLeX ? 1 : -1;
  const swappedLoadedMarginPct = staticMarginPct(report.neutralPointX, swappedLoadedCgX, report.macM, aftSign);
  const emptyMass = Math.max(1e-6, mass - payload.massKg);
  const emptyDelta = (battery.massKg * (xP - xB)) / emptyMass;
  const swappedEmptyCgX = report.emptyCgX + emptyDelta;
  const swappedEmptyMarginPct = staticMarginPct(report.neutralPointX, swappedEmptyCgX, report.macM, aftSign);
  const beforeWorst = Math.min(report.loadedStaticMarginPct, report.emptyStaticMarginPct);
  const afterWorst = Math.min(swappedLoadedMarginPct, swappedEmptyMarginPct);
  const beforeGrade = Math.max(gradeRank(marginGrade(report.loadedStaticMarginPct)), gradeRank(marginGrade(report.emptyStaticMarginPct)));
  const afterGrade = Math.max(gradeRank(marginGrade(swappedLoadedMarginPct)), gradeRank(marginGrade(swappedEmptyMarginPct)));
  const fixesMargin =
    (afterWorst >= 5 && beforeWorst < 5) || (afterWorst > beforeWorst + 0.4 && afterGrade < beforeGrade);
  return {
    possible: true,
    batteryName: batteries.map((part) => part.name).join("+"),
    payloadName: payloads.map((part) => part.name).join("+"),
    swappedLoadedCgX,
    swappedLoadedMarginPct,
    swappedEmptyMarginPct,
    fixesMargin,
    detail: `Swap ${batteries[0]!.name} (x=${xB.toFixed(3)} m) with ${payloads[0]!.name} (x=${xP.toFixed(3)} m): loaded CG ${report.loadedCgX.toFixed(3)} → ${swappedLoadedCgX.toFixed(3)} m, loaded SM ${report.loadedStaticMarginPct.toFixed(1)}% → ${swappedLoadedMarginPct.toFixed(1)}% MAC, empty SM ${report.emptyStaticMarginPct.toFixed(1)}% → ${swappedEmptyMarginPct.toFixed(1)}% MAC.`,
  };
}

function emptyReport(layout: AircraftLayout, notes: string[]): StabilityReport {
  return {
    applicable: false,
    layout,
    longitudinalAxis: "x",
    macM: 0,
    wingLeX: 0,
    wingAcX: 0,
    wingAreaM2: 0,
    tailAreaM2: 0,
    tailLeverArmM: 0,
    tailVolume: 0,
    tailLayout: "unknown",
    neutralPointX: 0,
    loadedCgX: 0,
    emptyCgX: 0,
    loadedCgMacPct: 0,
    emptyCgMacPct: 0,
    neutralPointMacPct: 0,
    loadedStaticMarginPct: 0,
    emptyStaticMarginPct: 0,
    payloadMassKg: 0,
    payloadPartNames: [],
    assumptions: ASSUMPTIONS,
    notes,
  };
}

function longitudinalAxis(layout: AircraftLayout, wings: CadPart[], tails: CadPart[]): LongAxis {
  if (layout === "tailsitter_vtol" && wingsAreVertical(wings)) return "z";
  const wing = bboxCenter(mergeBoxes(wings));
  if (tails.length > 0) {
    const tail = bboxCenter(mergeBoxes(tails));
    return Math.abs(tail.x - wing.x) >= Math.abs(tail.y - wing.y) ? "x" : "y";
  }
  const box = mergeBoxes(wings);
  const dx = box.max.x - box.min.x;
  const dy = box.max.y - box.min.y;
  return dx <= dy ? "x" : "y";
}

function wingsAreVertical(wings: CadPart[]): boolean {
  return wings.every((wing) => {
    const dx = wing.boundingBox.max.x - wing.boundingBox.min.x;
    const dy = wing.boundingBox.max.y - wing.boundingBox.min.y;
    const dz = wing.boundingBox.max.z - wing.boundingBox.min.z;
    return dz > 2 * dx || (dz > 2 * Math.min(dx, dy) && dz >= 0.5 * Math.max(dx, dy));
  });
}

interface CombinedSurface {
  areaM2: number;
  macM: number;
  le: number;
  aftSign: 1 | -1;
  ac: number;
}

function combineSurfaces(
  parts: CadPart[],
  axis: LongAxis,
  tails: CadPart[] = [],
  forcedAftSign?: 1 | -1,
): CombinedSurface {
  const box = mergeBoxes(parts);
  const areaM2 = Math.max(1e-6, parts.reduce((sum, part) => sum + planformArea(part), 0));
  const span = Math.max(1e-4, spanExtent(box, axis));
  const chord = Math.max(1e-4, box.max[axis] - box.min[axis]);
  const macM = Math.max(chord * 0.5, areaM2 / span);
  const aftSign = forcedAftSign ?? inferAftSign(box, axis, tails);
  const le = aftSign > 0 ? box.min[axis] : box.max[axis];
  const ac = le + aftSign * 0.25 * macM;
  return { areaM2, macM, le, aftSign, ac };
}

function combineTailSurfaces(parts: CadPart[], axis: LongAxis, aftSign: 1 | -1): CombinedSurface {
  const box = mergeBoxes(parts);
  const areaM2 = Math.max(
    0,
    parts.reduce((sum, part) => sum + (axis === "z" ? planformArea(part) : effectiveHorizontalTailArea(part)), 0),
  );
  const span = Math.max(1e-4, spanExtent(box, axis));
  const chord = Math.max(1e-4, box.max[axis] - box.min[axis]);
  const macM = Math.max(chord * 0.5, Math.max(areaM2, 1e-6) / span);
  const le = aftSign > 0 ? box.min[axis] : box.max[axis];
  const ac = le + aftSign * 0.25 * macM;
  return { areaM2, macM, le, aftSign, ac };
}

function spanExtent(box: CadPart["boundingBox"], axis: LongAxis): number {
  const dx = box.max.x - box.min.x;
  const dy = box.max.y - box.min.y;
  const dz = box.max.z - box.min.z;
  if (axis === "x") return Math.max(dy, dz);
  if (axis === "y") return Math.max(dx, dz);
  return Math.max(dx, dy);
}

function inferAftSign(wingBox: CadPart["boundingBox"], axis: LongAxis, tails: CadPart[]): 1 | -1 {
  if (axis === "z") return -1;
  if (tails.length === 0) return 1;
  const wingC = 0.5 * (wingBox.min[axis] + wingBox.max[axis]);
  const tailBox = mergeBoxes(tails);
  const tailC = 0.5 * (tailBox.min[axis] + tailBox.max[axis]);
  return tailC >= wingC ? 1 : -1;
}

function liftingTailParts(parts: CadPart[], axis: LongAxis): CadPart[] {
  const named = parts.filter((part) => !TAIL_FITTING_NAME.test(part.name));
  const pool = named.length > 0 ? named : parts;
  const areaOf = (part: CadPart) => (axis === "z" ? planformArea(part) : xyArea(part));
  const total = pool.reduce((sum, part) => sum + areaOf(part), 0);
  return pool.filter((part) => areaOf(part) >= 0.05 * Math.max(total, 1e-9));
}

export function effectiveHorizontalTailArea(part: CadPart): number {
  const dx = Math.max(0, part.boundingBox.max.x - part.boundingBox.min.x);
  const dy = Math.max(0, part.boundingBox.max.y - part.boundingBox.min.y);
  const dz = Math.max(0, part.boundingBox.max.z - part.boundingBox.min.z);
  const projected = dx * dy;
  if (projected <= 1e-9) return 0;
  if (dz > 3 * Math.max(dy, 1e-6) && dz >= dx) return 0;
  let dihedral = 0;
  if (dz > 0.15 * Math.max(dy, 1e-9)) {
    dihedral = Math.atan2(dz, Math.max(dy, 1e-9));
  }
  const c = Math.cos(dihedral);
  return projected * c * c;
}

function xyArea(part: CadPart): number {
  return Math.max(0, part.boundingBox.max.x - part.boundingBox.min.x) * Math.max(0, part.boundingBox.max.y - part.boundingBox.min.y);
}

function detectTandem(
  wings: CadPart[],
  axis: LongAxis,
  macM: number,
): { rear: CombinedSurface } | null {
  if (wings.length < 2) return null;
  const ranked = [...wings].sort((a, b) => planformArea(b) - planformArea(a));
  const a = ranked[0]!;
  const b = ranked[1]!;
  const areaA = planformArea(a);
  const areaB = planformArea(b);
  if (areaB < 0.45 * areaA) return null;
  const ca = axisCoord(a.centroid, axis);
  const cb = axisCoord(b.centroid, axis);
  if (Math.abs(ca - cb) < 0.6 * macM) return null;
  const rearPart = ca >= cb ? a : b;
  const rear = combineSurfaces([rearPart], axis, [], ca >= cb ? 1 : -1);
  return { rear };
}

function staticMarginPct(np: number, cg: number, macM: number, aftSign: 1 | -1): number {
  return (100 * aftSign * (np - cg)) / Math.max(1e-6, macM);
}

function cgMacPct(x: number, le: number, macM: number, aftSign: 1 | -1): number {
  return (100 * aftSign * (x - le)) / Math.max(1e-6, macM);
}

function centroidOf(parts: CadPart[]): Vec3 {
  const mass = parts.reduce((sum, part) => sum + part.massKg, 0);
  if (mass <= 1e-12) {
    const volume = parts.reduce((sum, part) => sum + part.volumeM3, 0);
    if (volume <= 1e-18) return { x: 0, y: 0, z: 0 };
    return {
      x: parts.reduce((sum, part) => sum + part.centroid.x * part.volumeM3, 0) / volume,
      y: parts.reduce((sum, part) => sum + part.centroid.y * part.volumeM3, 0) / volume,
      z: parts.reduce((sum, part) => sum + part.centroid.z * part.volumeM3, 0) / volume,
    };
  }
  return {
    x: parts.reduce((sum, part) => sum + part.centroid.x * part.massKg, 0) / mass,
    y: parts.reduce((sum, part) => sum + part.centroid.y * part.massKg, 0) / mass,
    z: parts.reduce((sum, part) => sum + part.centroid.z * part.massKg, 0) / mass,
  };
}

function massCentroid(parts: CadPart[]): { massKg: number; centroid: Vec3 } {
  return {
    massKg: parts.reduce((sum, part) => sum + part.massKg, 0),
    centroid: centroidOf(parts),
  };
}

function axisCoord(p: Vec3, axis: LongAxis): number {
  if (axis === "x") return p.x;
  if (axis === "y") return p.y;
  return p.z;
}

function mergeBoxes(parts: CadPart[]): CadPart["boundingBox"] {
  return {
    min: {
      x: Math.min(...parts.map((part) => part.boundingBox.min.x)),
      y: Math.min(...parts.map((part) => part.boundingBox.min.y)),
      z: Math.min(...parts.map((part) => part.boundingBox.min.z)),
    },
    max: {
      x: Math.max(...parts.map((part) => part.boundingBox.max.x)),
      y: Math.max(...parts.map((part) => part.boundingBox.max.y)),
      z: Math.max(...parts.map((part) => part.boundingBox.max.z)),
    },
  };
}

function bboxCenter(box: CadPart["boundingBox"]): Vec3 {
  return {
    x: 0.5 * (box.min.x + box.max.x),
    y: 0.5 * (box.min.y + box.max.y),
    z: 0.5 * (box.min.z + box.max.z),
  };
}

function gradeRank(grade: "pass" | "warn" | "fail"): number {
  if (grade === "fail") return 3;
  if (grade === "warn") return 2;
  return 1;
}
