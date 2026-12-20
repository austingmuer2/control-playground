import { planformArea } from "./vtol";
import type { CadAnalysis } from "../cad/types";
import type { QuadParams, WindForce } from "../sim/types";

const RHO = 1.225;

export interface HoverAeroModel {
  hoverWingAreaM2: number;
  hoverSideAreaM2: number;
  hoverCd: number;
  hoverCpDxM: number;
  hoverCpDzM: number;
}

export function hoverAeroFromCad(cad: CadAnalysis): HoverAeroModel | null {
  if (cad.layout !== "quadplane_vtol" && cad.layout !== "tailsitter_vtol" && cad.layout !== "fixed-wing") {
    return null;
  }
  const wingParts = cad.parts.filter((part) => part.role === "wing" || part.role === "aileron" || part.role === "flap");
  if (wingParts.length === 0) return null;
  const wingArea = Math.max(1e-4, wingParts.reduce((sum, part) => sum + planformArea(part), 0));
  const tailParts = cad.parts.filter((part) => part.role === "tail");
  const tailArea = tailParts.reduce((sum, part) => sum + planformArea(part), 0);
  const box = cad.assembly.boundingBox;
  const span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
  const height = Math.max(0.04, box.max.z - box.min.z);
  const sideArea = Math.max(0.05, 0.22 * span * height + 0.35 * tailArea + (cad.layout === "tailsitter_vtol" ? 0.85 * wingArea : 0.18 * wingArea));
  const cp = weightedCentroid(wingParts);
  return {
    hoverWingAreaM2: wingArea,
    hoverSideAreaM2: sideArea,
    hoverCd: cad.layout === "tailsitter_vtol" ? 1.2 : 1.1,
    hoverCpDxM: cp.x - cad.assembly.centroid.x,
    hoverCpDzM: cp.z - cad.assembly.centroid.z,
  };
}

export function applyHoverAero(params: QuadParams, aero: HoverAeroModel | null): QuadParams {
  if (!aero) return params;
  return { ...params, ...aero };
}

export function hasHoverAero(params: QuadParams): boolean {
  return (params.hoverWingAreaM2 ?? 0) > 0.04;
}

/** Hover-gust drag, lift, and pitching/weathercock torque from wing/tail area. */
export function hoverGustLoads(params: QuadParams, gustMs: number): WindForce {
  const speed = Math.max(0, gustMs);
  const q = 0.5 * RHO * speed * speed;
  const wing = params.hoverWingAreaM2 ?? 0;
  const side = params.hoverSideAreaM2 ?? 0.25 * wing;
  const cd = params.hoverCd ?? 1.1;
  const fx = q * cd * (wing + 0.55 * side);
  const fz = 0.18 * q * wing;
  const dx = params.hoverCpDxM ?? 0;
  const dz = params.hoverCpDzM ?? 0.03;
  const pitch = dx * fz - dz * fx;
  const weathercock = q * side * dx;
  return { fx, fz, torque: pitch + weathercock };
}

export function pointMassGustForceN(gustMs: number): number {
  return 0.18 * gustMs * gustMs;
}

function weightedCentroid(parts: CadAnalysis["parts"]): { x: number; y: number; z: number } {
  const area = parts.reduce((sum, part) => sum + planformArea(part), 0);
  if (area <= 1e-9) return { x: 0, y: 0, z: 0 };
  return {
    x: parts.reduce((sum, part) => sum + part.centroid.x * planformArea(part), 0) / area,
    y: parts.reduce((sum, part) => sum + part.centroid.y * planformArea(part), 0) / area,
    z: parts.reduce((sum, part) => sum + part.centroid.z * planformArea(part), 0) / area,
  };
}
