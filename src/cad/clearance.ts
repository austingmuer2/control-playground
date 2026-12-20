import { cadMeshes } from "./meshStore";
import type { BBox, CadAnalysis, CadPart, ClearanceReport, RotorClearance, TriangleMesh, Vec3 } from "./types";

const AIRFRAME_ROLES = new Set(["wing", "tail", "body", "pod", "leg", "flap", "aileron", "battery", "payload", "other"]);
/** Axial half-thickness of the spinning disc band used for horizontal collision / max safe diameter. */
export const PROP_DISC_HALF_THICKNESS_M = 0.035;

export function analyzeClearance(cad: CadAnalysis, meshes?: TriangleMesh[]): ClearanceReport {
  const meshList = meshes ?? cadMeshes(cad);
  const notes: string[] = [];
  const groundZM = groundPlaneZ(cad);
  const liftStations = liftRotorStations(cad);
  if (liftStations.length === 0 && !hasPusher(cad)) {
    return {
      applicable: false,
      rotors: [],
      minPropAirframeClearanceM: null,
      maxSafePropDiameterM: null,
      pusherGroundClearanceM: null,
      groundZM,
      notes: ["No lift rotors or pusher were detected; clearance checks skipped."],
    };
  }

  const propDiameterM = cad.propulsion.propDiameterM;
  const rotors: RotorClearance[] = liftStations.map((station) =>
    measureRotorClearance(cad, meshList, station, propDiameterM),
  );
  const minPropAirframeClearanceM =
    rotors.length > 0 ? Math.min(...rotors.map((rotor) => rotor.minClearance3dM)) : null;
  const maxSafePropDiameterM =
    rotors.length > 0 ? Math.min(...rotors.map((rotor) => rotor.maxSafePropDiameterM)) : null;

  let pusherGroundClearanceM: number | null = null;
  if (hasPusher(cad)) {
    pusherGroundClearanceM = measurePusherGroundClearance(cad, meshList, groundZM);
    notes.push(
      `Pusher ground clearance ${pusherGroundClearanceM.toFixed(3)} m relative to z_min=${groundZM.toFixed(3)} m.`,
    );
  }

  if (minPropAirframeClearanceM !== null) {
    notes.push(
      `Minimum prop-to-airframe 3D clearance ${minPropAirframeClearanceM.toFixed(3)} m; max safe prop diameter ${maxSafePropDiameterM?.toFixed(3)} m.`,
    );
  }
  notes.push("Hub exclusion removes the rotor's own motor/hub/mount around (cx, cy); remaining solids are airframe.");

  return {
    applicable: true,
    rotors,
    minPropAirframeClearanceM,
    maxSafePropDiameterM,
    pusherGroundClearanceM,
    groundZM,
    notes,
  };
}

export function clearanceSeverity(report: ClearanceReport): "pass" | "warn" | "fail" | null {
  if (!report.applicable) return null;
  const prop = report.minPropAirframeClearanceM;
  const ground = report.pusherGroundClearanceM;
  if ((prop !== null && prop <= 0) || (ground !== null && ground < 0.05)) return "fail";
  if ((prop !== null && prop < 0.03) || (ground !== null && ground < 0.12)) return "warn";
  return "pass";
}

function measureRotorClearance(
  cad: CadAnalysis,
  meshes: TriangleMesh[] | undefined,
  station: { name: string; position: Vec3 },
  propDiameterM: number,
): RotorClearance {
  const radius = Math.max(1e-4, propDiameterM / 2);
  const hubExclusionRadiusM = Math.max(0.035, 0.22 * radius);
  const cx = station.position.x;
  const cy = station.position.y;
  const cz = station.position.z;
  let minHorizontal = Infinity;
  let min3d = Infinity;
  let nearestPart: string | null = null;
  let minRadial = Infinity;

  const bandMin = cz - PROP_DISC_HALF_THICKNESS_M;
  const bandMax = cz + PROP_DISC_HALF_THICKNESS_M;

  const consider = (partName: string, p: Vec3, inDiscBand: boolean) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const radial = Math.hypot(dx, dy);
    if (radial <= hubExclusionRadiusM) return;
    const dz = p.z - cz;
    const horizontal = radial - radius;
    const dist3d = radial <= radius ? Math.abs(dz) : Math.hypot(radial - radius, dz);
    if (dist3d < min3d) {
      min3d = dist3d;
      nearestPart = partName;
    }
    if (!inDiscBand) return;
    minHorizontal = Math.min(minHorizontal, horizontal);
    minRadial = Math.min(minRadial, radial);
  };

  for (const part of cad.parts) {
    if (isOwnRotorHardware(part, station, hubExclusionRadiusM)) continue;
    if (part.role === "prop" || part.role === "motor" || part.role === "pusher") continue;
    if (!AIRFRAME_ROLES.has(part.role) && part.role !== "other") continue;
    const mesh = meshes?.find((item) => item.name === part.name);
    if (mesh) visitMeshBand(mesh, bandMin, bandMax, (p, inBand) => consider(part.name, p, inBand));
    else visitBoxBand(part.boundingBox, bandMin, bandMax, (p, inBand) => consider(part.name, p, inBand));
  }

  if (!Number.isFinite(min3d)) {
    min3d = radius;
    nearestPart = null;
  }
  if (!Number.isFinite(minRadial)) {
    minHorizontal = Math.max(radius, 0.25);
    minRadial = radius + minHorizontal;
  }

  return {
    name: station.name,
    center: { ...station.position },
    propDiameterM,
    hubExclusionRadiusM,
    minHorizontalClearanceM: minHorizontal,
    minClearance3dM: min3d,
    nearestPart,
    maxSafePropDiameterM: Math.max(0, 2 * minRadial),
  };
}

function measurePusherGroundClearance(
  cad: CadAnalysis,
  meshes: TriangleMesh[] | undefined,
  groundZM: number,
): number {
  const pushers = cad.parts.filter((part) => part.role === "pusher" || /pusher/i.test(part.name));
  if (pushers.length === 0) return Infinity;
  let lowest = Infinity;
  for (const part of pushers) {
    const radius = pusherRadiusM(part, cad.propulsion.propDiameterM);
    const mesh = meshes?.find((item) => item.name === part.name);
    if (mesh) {
      visitMesh(mesh, (p) => {
        lowest = Math.min(lowest, p.z);
      });
    }
    lowest = Math.min(lowest, part.centroid.z - radius, part.boundingBox.min.z);
  }
  return lowest - groundZM;
}

function pusherRadiusM(part: CadPart, fallbackDiameterM: number): number {
  const dy = part.boundingBox.max.y - part.boundingBox.min.y;
  const dz = part.boundingBox.max.z - part.boundingBox.min.z;
  const fromBox = 0.5 * Math.max(dy, dz);
  if (fromBox > 0.02) return fromBox;
  if (part.horizontalDiameterM && part.horizontalDiameterM > 0.04) return part.horizontalDiameterM / 2;
  return Math.max(0.04, fallbackDiameterM / 2);
}

function liftRotorStations(cad: CadAnalysis): Array<{ name: string; position: Vec3 }> {
  if (cad.rotors.length > 0) {
    return cad.rotors.map((rotor) => {
      const prop = cad.parts.find(
        (part) =>
          part.role === "prop" &&
          Math.hypot(part.centroid.x - rotor.position.x, part.centroid.y - rotor.position.y) < 0.12,
      );
      return {
        name: rotor.name,
        position: prop ? { ...prop.centroid } : { ...rotor.position },
      };
    });
  }
  return cad.parts
    .filter((part) => part.role === "prop" && !/pusher/i.test(part.name))
    .map((part) => ({ name: part.name, position: { ...part.centroid } }));
}

function isOwnRotorHardware(
  part: CadPart,
  station: { name: string; position: Vec3 },
  hubExclusionRadiusM: number,
): boolean {
  const radial = Math.hypot(part.centroid.x - station.position.x, part.centroid.y - station.position.y);
  if (radial > hubExclusionRadiusM * 1.8) return false;
  if (part.role === "motor" || part.role === "prop") return true;
  return /motor|hub|mount|nacelle/i.test(part.name);
}

function hasPusher(cad: CadAnalysis): boolean {
  return cad.parts.some((part) => part.role === "pusher" || /pusher/i.test(part.name));
}

function groundPlaneZ(cad: CadAnalysis): number {
  const feet = cad.parts.filter((part) => part.role === "leg" || /gear|foot|feet|skid/i.test(part.name));
  if (feet.length > 0) return Math.min(...feet.map((part) => part.boundingBox.min.z));
  const fuselage = cad.parts.filter((part) => part.role === "body");
  if (fuselage.length > 0) return Math.min(...fuselage.map((part) => part.boundingBox.min.z));
  return cad.assembly.boundingBox.min.z;
}

function visitMesh(mesh: TriangleMesh, visit: (p: Vec3) => void): void {
  visitMeshBand(mesh, -Infinity, Infinity, (p) => visit(p));
}

function visitMeshBand(
  mesh: TriangleMesh,
  bandMin: number,
  bandMax: number,
  visit: (p: Vec3, inDiscBand: boolean) => void,
): void {
  const seen = new Set<number>();
  const indices = mesh.indices.length > 0 ? mesh.indices : null;
  const count = indices ? indices.length : mesh.positions.length / 3;
  for (let i = 0; i < count; i += 1) {
    const index = indices ? indices[i]! : i;
    if (seen.has(index)) continue;
    seen.add(index);
    const p = {
      x: mesh.positions[index * 3]!,
      y: mesh.positions[index * 3 + 1]!,
      z: mesh.positions[index * 3 + 2]!,
    };
    visit(p, p.z >= bandMin && p.z <= bandMax);
  }
  const triCount = Math.floor(mesh.indices.length / 3);
  for (let t = 0; t < triCount; t += 1) {
    const a = vertex(mesh, mesh.indices[t * 3]!);
    const b = vertex(mesh, mesh.indices[t * 3 + 1]!);
    const c = vertex(mesh, mesh.indices[t * 3 + 2]!);
    const minZ = Math.min(a.z, b.z, c.z);
    const maxZ = Math.max(a.z, b.z, c.z);
    const overlaps = maxZ >= bandMin && minZ <= bandMax;
    const centroid = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 };
    visit(centroid, overlaps);
    if (overlaps) {
      visit(a, true);
      visit(b, true);
      visit(c, true);
    }
  }
}

function visitBoxBand(
  box: BBox,
  bandMin: number,
  bandMax: number,
  visit: (p: Vec3, inDiscBand: boolean) => void,
): void {
  const xs = [box.min.x, 0.5 * (box.min.x + box.max.x), box.max.x];
  const ys = [box.min.y, 0.5 * (box.min.y + box.max.y), box.max.y];
  const zs = [box.min.z, 0.5 * (box.min.z + box.max.z), box.max.z];
  const boxOverlaps = box.max.z >= bandMin && box.min.z <= bandMax;
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        visit({ x, y, z }, boxOverlaps && z >= bandMin && z <= bandMax);
      }
      if (boxOverlaps) {
        const z = Math.min(bandMax, Math.max(bandMin, 0.5 * (box.min.z + box.max.z)));
        visit({ x, y, z }, true);
      }
    }
  }
}

function vertex(mesh: TriangleMesh, index: number): Vec3 {
  return {
    x: mesh.positions[index * 3]!,
    y: mesh.positions[index * 3 + 1]!,
    z: mesh.positions[index * 3 + 2]!,
  };
}
