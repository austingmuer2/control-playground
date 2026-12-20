import { bboxExtent, cross, dot, emptyBBox, expandBBox, sub, zeroMat3 } from "./math";
import type { BBox, MassProperties, Mat3, TriangleMesh, Vec3 } from "./types";

function vertex(mesh: TriangleMesh, index: number): Vec3 {
  const i = index * 3;
  return { x: mesh.positions[i]!, y: mesh.positions[i + 1]!, z: mesh.positions[i + 2]! };
}

/**
 * Closed-mesh mass properties via the tetrahedral divergence theorem.
 * Each triangle forms a tetrahedron with the origin; signed volume, first
 * moments, and second moments are accumulated, then the inertia tensor is
 * shifted from the origin to the part centroid.
 */
export function computeMassProperties(mesh: TriangleMesh, density = 1): MassProperties {
  let signedVolume = 0;
  let area = 0;
  const first = { x: 0, y: 0, z: 0 };
  let xx = 0;
  let yy = 0;
  let zz = 0;
  let xy = 0;
  let yz = 0;
  let zx = 0;

  const triCount = Math.floor(mesh.indices.length / 3);
  for (let t = 0; t < triCount; t += 1) {
    const a = vertex(mesh, mesh.indices[t * 3]!);
    const b = vertex(mesh, mesh.indices[t * 3 + 1]!);
    const c = vertex(mesh, mesh.indices[t * 3 + 2]!);
    const n = cross(sub(b, a), sub(c, a));
    area += 0.5 * Math.hypot(n.x, n.y, n.z);

    const tetVol = dot(a, cross(b, c)) / 6;
    signedVolume += tetVol;

    first.x += (tetVol * (a.x + b.x + c.x)) / 4;
    first.y += (tetVol * (a.y + b.y + c.y)) / 4;
    first.z += (tetVol * (a.z + b.z + c.z)) / 4;

    xx += (tetVol / 10) * (a.x * a.x + b.x * b.x + c.x * c.x + a.x * b.x + a.x * c.x + b.x * c.x);
    yy += (tetVol / 10) * (a.y * a.y + b.y * b.y + c.y * c.y + a.y * b.y + a.y * c.y + b.y * c.y);
    zz += (tetVol / 10) * (a.z * a.z + b.z * b.z + c.z * c.z + a.z * b.z + a.z * c.z + b.z * c.z);
    xy +=
      (tetVol / 20) *
      (2 * a.x * a.y + 2 * b.x * b.y + 2 * c.x * c.y + a.x * b.y + b.x * a.y + a.x * c.y + c.x * a.y + b.x * c.y + c.x * b.y);
    yz +=
      (tetVol / 20) *
      (2 * a.y * a.z + 2 * b.y * b.z + 2 * c.y * c.z + a.y * b.z + b.y * a.z + a.y * c.z + c.y * a.z + b.y * c.z + c.y * b.z);
    zx +=
      (tetVol / 20) *
      (2 * a.z * a.x + 2 * b.z * b.x + 2 * c.z * c.x + a.z * b.x + b.z * a.x + a.z * c.x + c.z * a.x + b.z * c.x + c.z * b.x);
  }

  const volume = Math.abs(signedVolume);
  const sign = signedVolume < 0 ? -1 : 1;
  const centroid =
    volume > 1e-18
      ? { x: (sign * first.x) / volume, y: (sign * first.y) / volume, z: (sign * first.z) / volume }
      : meshCentroidFallback(mesh);

  const mass = density * volume;
  const ixx = density * sign * (yy + zz);
  const iyy = density * sign * (zz + xx);
  const izz = density * sign * (xx + yy);
  const ixy = -density * sign * xy;
  const iyz = -density * sign * yz;
  const izx = -density * sign * zx;
  const inertiaOrigin: Mat3 = [
    [ixx, ixy, izx],
    [ixy, iyy, iyz],
    [izx, iyz, izz],
  ];

  const inertiaCg = shiftInertiaToCg(inertiaOrigin, mass, centroid);
  return {
    volumeM3: volume,
    signedVolumeM3: signedVolume,
    surfaceAreaM2: area,
    centroid,
    inertiaOrigin,
    inertiaCg,
  };
}

function shiftInertiaToCg(inertiaOrigin: Mat3, mass: number, cg: Vec3): Mat3 {
  const r2 = cg.x * cg.x + cg.y * cg.y + cg.z * cg.z;
  return [
    [
      inertiaOrigin[0][0] - mass * (r2 - cg.x * cg.x),
      inertiaOrigin[0][1] + mass * cg.x * cg.y,
      inertiaOrigin[0][2] + mass * cg.x * cg.z,
    ],
    [
      inertiaOrigin[1][0] + mass * cg.y * cg.x,
      inertiaOrigin[1][1] - mass * (r2 - cg.y * cg.y),
      inertiaOrigin[1][2] + mass * cg.y * cg.z,
    ],
    [
      inertiaOrigin[2][0] + mass * cg.z * cg.x,
      inertiaOrigin[2][1] + mass * cg.z * cg.y,
      inertiaOrigin[2][2] - mass * (r2 - cg.z * cg.z),
    ],
  ];
}

function meshCentroidFallback(mesh: TriangleMesh): Vec3 {
  if (mesh.positions.length < 3) return { x: 0, y: 0, z: 0 };
  let x = 0;
  let y = 0;
  let z = 0;
  const n = mesh.positions.length / 3;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    x += mesh.positions[i]!;
    y += mesh.positions[i + 1]!;
    z += mesh.positions[i + 2]!;
  }
  return { x: x / n, y: y / n, z: z / n };
}

export function meshBoundingBox(mesh: TriangleMesh): BBox {
  const box = emptyBBox();
  const seen = new Set<number>();
  const visit = (index: number) => {
    if (seen.has(index)) return;
    seen.add(index);
    const i = index * 3;
    expandBBox(box, { x: mesh.positions[i]!, y: mesh.positions[i + 1]!, z: mesh.positions[i + 2]! });
  };
  if (mesh.indices.length > 0) {
    for (const index of mesh.indices) visit(index);
  } else {
    for (let i = 0; i < mesh.positions.length / 3; i += 1) visit(i);
  }
  return box;
}

/** Tip-to-tip diameter from vertex radius about the XY centroid. Rotation-invariant. */
export function meshHorizontalDiameterM(mesh: TriangleMesh): number {
  const indices = uniqueVertexIndices(mesh);
  if (indices.length === 0) return 0;
  let cx = 0;
  let cy = 0;
  for (const index of indices) {
    cx += mesh.positions[index * 3]!;
    cy += mesh.positions[index * 3 + 1]!;
  }
  cx /= indices.length;
  cy /= indices.length;
  let maxR = 0;
  for (const index of indices) {
    const dx = mesh.positions[index * 3]! - cx;
    const dy = mesh.positions[index * 3 + 1]! - cy;
    maxR = Math.max(maxR, Math.hypot(dx, dy));
  }
  return 2 * maxR;
}

function uniqueVertexIndices(mesh: TriangleMesh): number[] {
  const seen = new Set<number>();
  if (mesh.indices.length > 0) {
    for (const index of mesh.indices) seen.add(index);
  } else {
    for (let i = 0; i < mesh.positions.length / 3; i += 1) seen.add(i);
  }
  return [...seen];
}

export function scaleMesh(mesh: TriangleMesh, factor: number): TriangleMesh {
  if (factor === 1) return mesh;
  const positions = new Float64Array(mesh.positions.length);
  for (let i = 0; i < mesh.positions.length; i += 1) {
    positions[i] = mesh.positions[i]! * factor;
  }
  return { name: mesh.name, positions, indices: mesh.indices };
}

export function transformYUpToZUp(mesh: TriangleMesh): TriangleMesh {
  const positions = new Float64Array(mesh.positions.length);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i]!;
    const y = mesh.positions[i + 1]!;
    const z = mesh.positions[i + 2]!;
    positions[i] = x;
    positions[i + 1] = -z;
    positions[i + 2] = y;
  }
  return { name: mesh.name, positions, indices: mesh.indices };
}

export function mergeBoundingBoxes(boxes: BBox[]): BBox {
  const out = emptyBBox();
  for (const box of boxes) {
    expandBBox(out, box.min);
    expandBBox(out, box.max);
  }
  return out;
}

export function assemblyExtentMeters(meshes: TriangleMesh[]): number {
  return bboxExtent(mergeBoundingBoxes(meshes.map(meshBoundingBox)));
}

export function inertiaAboutAssemblyCg(
  parts: Array<{ massKg: number; centroid: Vec3; inertiaCg: Mat3 }>,
  assemblyCg: Vec3,
): Mat3 {
  let tensor = zeroMat3();
  for (const part of parts) {
    const r = sub(part.centroid, assemblyCg);
    const shifted = [
      [
        part.inertiaCg[0][0] + part.massKg * (r.y * r.y + r.z * r.z),
        part.inertiaCg[0][1] - part.massKg * r.x * r.y,
        part.inertiaCg[0][2] - part.massKg * r.x * r.z,
      ],
      [
        part.inertiaCg[1][0] - part.massKg * r.y * r.x,
        part.inertiaCg[1][1] + part.massKg * (r.x * r.x + r.z * r.z),
        part.inertiaCg[1][2] - part.massKg * r.y * r.z,
      ],
      [
        part.inertiaCg[2][0] - part.massKg * r.z * r.x,
        part.inertiaCg[2][1] - part.massKg * r.z * r.y,
        part.inertiaCg[2][2] + part.massKg * (r.x * r.x + r.y * r.y),
      ],
    ] as Mat3;
    tensor = [
      [tensor[0][0] + shifted[0][0], tensor[0][1] + shifted[0][1], tensor[0][2] + shifted[0][2]],
      [tensor[1][0] + shifted[1][0], tensor[1][1] + shifted[1][1], tensor[1][2] + shifted[1][2]],
      [tensor[2][0] + shifted[2][0], tensor[2][1] + shifted[2][1], tensor[2][2] + shifted[2][2]],
    ];
  }
  return tensor;
}

export function triangleCount(mesh: TriangleMesh): number {
  return Math.floor(mesh.indices.length / 3);
}

export function weldPositions(positions: number[], indices: number[]): { positions: Float64Array; indices: Uint32Array } {
  return { positions: Float64Array.from(positions), indices: Uint32Array.from(indices) };
}
