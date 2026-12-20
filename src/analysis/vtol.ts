import type { CadAnalysis } from "../cad/types";

export interface VtolReport {
  applicable: boolean;
  layout: CadAnalysis["layout"];
  wingAreaM2: number;
  wingLoadingNpm2: number;
  wingLoadingLbFt2: number;
  stallSpeedMs: number;
  transitionSpeedMs: number;
  transitionMarginMs: number;
  pusherThrustToWeight: number | null;
  tailsitterTipOverRisk: "low" | "medium" | "high" | null;
  weathercockMomentNm: number | null;
  wingLoadingWarnNpm2: number;
  wingLoadingFailNpm2: number;
  notes: string[];
}

const RHO = 1.225;
const GRAVITY = 9.81;

export function analyzeVtol(cad: CadAnalysis): VtolReport {
  const applicable = cad.layout === "quadplane_vtol" || cad.layout === "tailsitter_vtol";
  const notes: string[] = [];
  if (!applicable) {
    return {
      applicable: false,
      layout: cad.layout,
      wingAreaM2: 0,
      wingLoadingNpm2: 0,
      wingLoadingLbFt2: 0,
      stallSpeedMs: 0,
      transitionSpeedMs: 0,
      transitionMarginMs: 0,
      pusherThrustToWeight: null,
      tailsitterTipOverRisk: null,
      weathercockMomentNm: null,
      wingLoadingWarnNpm2: 120,
      wingLoadingFailNpm2: 180,
      notes: ["Layout is not a VTOL wing configuration; wing-loading checks skipped."],
    };
  }

  const wingParts = cad.parts.filter((part) => part.role === "wing" || part.role === "aileron" || part.role === "flap");
  const wingAreaM2 = Math.max(1e-4, wingParts.reduce((sum, part) => sum + planformArea(part), 0));
  const weight = cad.assembly.massKg * GRAVITY;
  const wingLoadingNpm2 = weight / wingAreaM2;
  const wingLoadingLbFt2 = wingLoadingNpm2 * 0.0208854;
  const clMax = cad.propulsion.wingCLMax;
  const stallSpeedMs = Math.sqrt((2 * weight) / (RHO * wingAreaM2 * Math.max(0.3, clMax)));
  const transitionSpeedMs = stallSpeedMs * 1.25;
  const cruiseGuess = Math.max(transitionSpeedMs + 2, stallSpeedMs * 1.6);
  const transitionMarginMs = cruiseGuess - transitionSpeedMs;
  notes.push(`Projected wing planform ${wingAreaM2.toFixed(3)} m² from ${wingParts.length} lifting surface(s).`);

  let pusherThrustToWeight: number | null = null;
  if (cad.layout === "quadplane_vtol") {
    pusherThrustToWeight = cad.propulsion.pusherMaxThrustN / Math.max(1e-6, weight);
    notes.push(`Pusher T/W ${pusherThrustToWeight.toFixed(2)}.`);
  }

  let tailsitterTipOverRisk: VtolReport["tailsitterTipOverRisk"] = null;
  let weathercockMomentNm: number | null = null;
  if (cad.layout === "tailsitter_vtol") {
    const box = cad.assembly.boundingBox;
    const span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
    const height = Math.max(0.05, box.max.z - box.min.z);
    const sideArea = span * height * 0.35;
    const crosswind = 6;
    const q = 0.5 * RHO * crosswind * crosswind;
    weathercockMomentNm = q * sideArea * (height * 0.45);
    const hoverAuthority = cad.rotors.length * cad.propulsion.maxThrustPerMotorN * 0.12 * Math.max(0.08, span / 2);
    const ratio = weathercockMomentNm / Math.max(1e-6, hoverAuthority);
    tailsitterTipOverRisk = ratio > 0.85 ? "high" : ratio > 0.45 ? "medium" : "low";
    notes.push(`6 m/s hover crosswind weathercock moment ${weathercockMomentNm.toFixed(2)} N·m.`);
  }

  const thresholds = wingLoadingThresholds(cad.assembly.massKg);
  return {
    applicable: true,
    layout: cad.layout,
    wingAreaM2,
    wingLoadingNpm2,
    wingLoadingLbFt2,
    stallSpeedMs,
    transitionSpeedMs,
    transitionMarginMs,
    pusherThrustToWeight,
    tailsitterTipOverRisk,
    weathercockMomentNm,
    wingLoadingWarnNpm2: thresholds.warn,
    wingLoadingFailNpm2: thresholds.fail,
    notes,
  };
}

export function wingLoadingThresholds(massKg: number): { warn: number; fail: number } {
  if (massKg >= 10) return { warn: 220, fail: 300 };
  return { warn: 120, fail: 180 };
}

export function wingLoadingSeverity(
  massKg: number,
  wingLoadingNpm2: number,
  stallSpeedMs: number,
): "pass" | "warn" | "fail" {
  const thresholds = wingLoadingThresholds(massKg);
  if (wingLoadingNpm2 > thresholds.fail || stallSpeedMs > 23) return "fail";
  if (wingLoadingNpm2 > thresholds.warn || stallSpeedMs > 19) return "warn";
  return "pass";
}

/** Planform from the two largest AABB edges so vertical tailsitter wings keep chord × span. */
export function planformArea(part: CadAnalysis["parts"][number]): number {
  const dx = Math.max(0, part.boundingBox.max.x - part.boundingBox.min.x);
  const dy = Math.max(0, part.boundingBox.max.y - part.boundingBox.min.y);
  const dz = Math.max(0, part.boundingBox.max.z - part.boundingBox.min.z);
  const projected = Math.max(dx * dy, dx * dz, dy * dz);
  if (projected > 1e-6) return projected;
  return Math.max(projected, part.surfaceAreaM2 * 0.5);
}
