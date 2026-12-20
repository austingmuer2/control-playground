import type { TriangleMesh } from "../../src/cad/types";

export function boxMesh(name: string, xmin: number, ymin: number, zmin: number, xmax: number, ymax: number, zmax: number): TriangleMesh {
  const v = [
    [xmin, ymin, zmin],
    [xmax, ymin, zmin],
    [xmax, ymax, zmin],
    [xmin, ymax, zmin],
    [xmin, ymin, zmax],
    [xmax, ymin, zmax],
    [xmax, ymax, zmax],
    [xmin, ymax, zmax],
  ];
  const faces = [
    [0, 3, 2], [0, 2, 1],
    [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6],
    [3, 0, 4], [3, 4, 7],
  ];
  const positions = new Float64Array(v.flat());
  const indices = Uint32Array.from(faces.flat());
  return { name, positions, indices };
}

export function encodeBinaryStl(mesh: TriangleMesh): Uint8Array {
  const triCount = mesh.indices.length / 3;
  const out = new Uint8Array(84 + triCount * 50);
  const view = new DataView(out.buffer);
  view.setUint32(80, triCount, true);
  for (let t = 0; t < triCount; t += 1) {
    const base = 84 + t * 50 + 12;
    for (let k = 0; k < 3; k += 1) {
      const i = mesh.indices[t * 3 + k]! * 3;
      view.setFloat32(base + k * 12, mesh.positions[i]!, true);
      view.setFloat32(base + k * 12 + 4, mesh.positions[i + 1]!, true);
      view.setFloat32(base + k * 12 + 8, mesh.positions[i + 2]!, true);
    }
  }
  return out;
}

export function encodeObj(meshes: TriangleMesh[]): string {
  const lines: string[] = [];
  let offset = 1;
  for (const mesh of meshes) {
    lines.push(`o ${mesh.name}`);
    const count = mesh.positions.length / 3;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      lines.push(`v ${mesh.positions[i]} ${mesh.positions[i + 1]} ${mesh.positions[i + 2]}`);
    }
    for (let t = 0; t < mesh.indices.length; t += 3) {
      lines.push(`f ${mesh.indices[t]! + offset} ${mesh.indices[t + 1]! + offset} ${mesh.indices[t + 2]! + offset}`);
    }
    offset += count;
  }
  return lines.join("\n");
}

export function quadMeshes(units: "m" | "mm" = "m"): TriangleMesh[] {
  const s = units === "mm" ? 1000 : 1;
  return [
    boxMesh("body", -0.04 * s, -0.04 * s, -0.015 * s, 0.04 * s, 0.04 * s, 0.015 * s),
    boxMesh("battery", -0.025 * s, -0.015 * s, -0.028 * s, 0.025 * s, 0.015 * s, -0.015 * s),
    boxMesh("motor1", 0.155 * s, 0.155 * s, 0.01 * s, 0.185 * s, 0.185 * s, 0.04 * s),
    boxMesh("motor2", -0.185 * s, 0.155 * s, 0.01 * s, -0.155 * s, 0.185 * s, 0.04 * s),
    boxMesh("motor3", -0.185 * s, -0.185 * s, 0.01 * s, -0.155 * s, -0.155 * s, 0.04 * s),
    boxMesh("motor4", 0.155 * s, -0.185 * s, 0.01 * s, 0.185 * s, -0.155 * s, 0.04 * s),
  ];
}

export function hexMeshes(): TriangleMesh[] {
  const meshes = [boxMesh("body", -0.05, -0.05, -0.02, 0.05, 0.05, 0.02)];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const x = 0.22 * Math.cos(a);
    const y = 0.22 * Math.sin(a);
    meshes.push(boxMesh(`motor${i + 1}`, x - 0.015, y - 0.015, 0.01, x + 0.015, y + 0.015, 0.04));
  }
  return meshes;
}
