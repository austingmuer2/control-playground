import type { Mat3, Vec3 } from "../cad/types";
import type { ExportFrame } from "./types";

export const EXPORT_FRAMES = ["flu", "enu", "frd", "ned", "z-up", "y-up"] as const;

export function parseExportFrame(value: unknown): ExportFrame | null {
  if (value === undefined) return "flu";
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return (EXPORT_FRAMES as readonly string[]).includes(normalized) ? (normalized as ExportFrame) : null;
}

/**
 * CAD analysis stores geometry as z-up after optional y-up conversion.
 * This exporter treats that z-up body frame as FLU (x forward, y left, z up),
 * which matches Gazebo body FLU / world ENU.
 *
 * ArduPilot body is FRD (x forward, y right, z down) and navigation is NED.
 * FLU ↔ FRD is a 180° rotation about +X: y and z change sign.
 */
export function fluToFrdPoint(point: Vec3): Vec3 {
  return { x: point.x, y: -point.y, z: -point.z };
}

export function frdToFluPoint(point: Vec3): Vec3 {
  return fluToFrdPoint(point);
}

export function fluToFrdTensor(inertia: Mat3): Mat3 {
  // R = diag(1, -1, -1); I' = R I R^T flips Ixy and Ixz, leaves Iyz unchanged.
  return [
    [inertia[0][0], -inertia[0][1], -inertia[0][2]],
    [-inertia[1][0], inertia[1][1], inertia[1][2]],
    [-inertia[2][0], inertia[2][1], inertia[2][2]],
  ];
}

export function frdToFluTensor(inertia: Mat3): Mat3 {
  return fluToFrdTensor(inertia);
}

export function yUpToFluPoint(point: Vec3): Vec3 {
  // Same mapping as CAD y-up → z-up: (x, y, z)_yup → (x, -z, y)_zup/FLU.
  return { x: point.x, y: -point.z, z: point.y };
}

export function yUpToFluTensor(inertia: Mat3): Mat3 {
  // R maps (x, y, z) → (x, -z, y): I' = R I R^T
  const ixx = inertia[0][0];
  const iyy = inertia[1][1];
  const izz = inertia[2][2];
  const ixy = inertia[0][1];
  const ixz = inertia[0][2];
  const iyz = inertia[1][2];
  return [
    [ixx, -ixz, ixy],
    [-ixz, izz, -iyz],
    [ixy, -iyz, iyy],
  ];
}

export function isFrdFrame(frame: ExportFrame): boolean {
  return frame === "frd" || frame === "ned";
}

export function isYUpFrame(frame: ExportFrame): boolean {
  return frame === "y-up";
}

export function toFluPoint(point: Vec3, frame: ExportFrame): Vec3 {
  if (isFrdFrame(frame)) return frdToFluPoint(point);
  if (isYUpFrame(frame)) return yUpToFluPoint(point);
  return { ...point };
}

export function toFluTensor(inertia: Mat3, frame: ExportFrame): Mat3 {
  if (isFrdFrame(frame)) return frdToFluTensor(inertia);
  if (isYUpFrame(frame)) return yUpToFluTensor(inertia);
  return [
    [inertia[0][0], inertia[0][1], inertia[0][2]],
    [inertia[1][0], inertia[1][1], inertia[1][2]],
    [inertia[2][0], inertia[2][1], inertia[2][2]],
  ];
}
