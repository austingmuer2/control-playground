import { assemblyExtentMeters } from "./mesh";
import type { CoordinateFrame, LengthUnit, TriangleMesh } from "./types";

export function detectUnits(meshes: TriangleMesh[], explicit?: LengthUnit): { units: LengthUnit; source: "explicit" | "heuristic" } {
  if (explicit) return { units: explicit, source: "explicit" };
  const extent = assemblyExtentMeters(meshes);
  if (extent > 20) return { units: "mm", source: "heuristic" };
  if (extent > 5) return { units: "cm", source: "heuristic" };
  return { units: "m", source: "heuristic" };
}

export function defaultFrame(explicit?: CoordinateFrame): CoordinateFrame {
  return explicit ?? "z-up";
}
