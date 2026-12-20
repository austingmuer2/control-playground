import type { BBox, Mat3, Vec3 } from "./types";

export function vec(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function norm(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function emptyBBox(): BBox {
  return {
    min: { x: Infinity, y: Infinity, z: Infinity },
    max: { x: -Infinity, y: -Infinity, z: -Infinity },
  };
}

export function expandBBox(box: BBox, p: Vec3): void {
  box.min.x = Math.min(box.min.x, p.x);
  box.min.y = Math.min(box.min.y, p.y);
  box.min.z = Math.min(box.min.z, p.z);
  box.max.x = Math.max(box.max.x, p.x);
  box.max.y = Math.max(box.max.y, p.y);
  box.max.z = Math.max(box.max.z, p.z);
}

export function bboxExtent(box: BBox): number {
  return Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z);
}

export function zeroMat3(): Mat3 {
  return [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
}

export function addMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    [a[0][0] + b[0][0], a[0][1] + b[0][1], a[0][2] + b[0][2]],
    [a[1][0] + b[1][0], a[1][1] + b[1][1], a[1][2] + b[1][2]],
    [a[2][0] + b[2][0], a[2][1] + b[2][1], a[2][2] + b[2][2]],
  ];
}

export function scaleMat3(a: Mat3, s: number): Mat3 {
  return [
    [a[0][0] * s, a[0][1] * s, a[0][2] * s],
    [a[1][0] * s, a[1][1] * s, a[1][2] * s],
    [a[2][0] * s, a[2][1] * s, a[2][2] * s],
  ];
}

/** Parallel-axis shift of an inertia tensor from the CG to a point offset by r. */
export function parallelAxis(inertiaCg: Mat3, mass: number, r: Vec3): Mat3 {
  const r2 = r.x * r.x + r.y * r.y + r.z * r.z;
  return [
    [
      inertiaCg[0][0] + mass * (r2 - r.x * r.x),
      inertiaCg[0][1] - mass * r.x * r.y,
      inertiaCg[0][2] - mass * r.x * r.z,
    ],
    [
      inertiaCg[1][0] - mass * r.y * r.x,
      inertiaCg[1][1] + mass * (r2 - r.y * r.y),
      inertiaCg[1][2] - mass * r.y * r.z,
    ],
    [
      inertiaCg[2][0] - mass * r.z * r.x,
      inertiaCg[2][1] - mass * r.z * r.y,
      inertiaCg[2][2] + mass * (r2 - r.z * r.z),
    ],
  ];
}

export function unitScaleToMeters(unit: "mm" | "cm" | "m" | "in"): number {
  if (unit === "mm") return 0.001;
  if (unit === "cm") return 0.01;
  if (unit === "in") return 0.0254;
  return 1;
}
