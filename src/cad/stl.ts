import type { TriangleMesh } from "./types";

function isAsciiStl(buffer: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false }).decode(buffer.subarray(0, Math.min(buffer.length, 256))).trimStart();
  if (!head.toLowerCase().startsWith("solid")) return false;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(buffer.subarray(0, Math.min(buffer.length, 512)));
  return /facet|endsolid/i.test(text);
}

export function parseStl(buffer: Uint8Array, fallbackName = "solid"): TriangleMesh[] {
  if (buffer.byteLength < 15) {
    throw new Error("STL file is too small to contain a mesh");
  }
  return isAsciiStl(buffer) ? parseAsciiStl(buffer, fallbackName) : [parseBinaryStl(buffer, fallbackName)];
}

function parseAsciiStl(buffer: Uint8Array, fallbackName: string): TriangleMesh[] {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  const meshes: TriangleMesh[] = [];
  const solidRe = /solid\s*([^\n]*)([\s\S]*?)endsolid[^\n]*/gi;
  let match: RegExpExecArray | null;
  let found = false;
  while ((match = solidRe.exec(text))) {
    found = true;
    const name = match[1]!.trim() || fallbackName;
    meshes.push(parseAsciiSolid(name, match[2]!));
  }
  if (!found) {
    meshes.push(parseAsciiSolid(fallbackName, text));
  }
  if (meshes.every((mesh) => mesh.indices.length === 0)) {
    throw new Error("ASCII STL contained no triangles");
  }
  return meshes;
}

function parseAsciiSolid(name: string, body: string): TriangleMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const vertexRe = /vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi;
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = vertexRe.exec(body))) {
    positions.push(Number(match[1]), Number(match[2]), Number(match[3]));
    indices.push(count);
    count += 1;
  }
  if (count % 3 !== 0) {
    throw new Error(`ASCII STL solid "${name}" has a vertex count that is not a multiple of 3`);
  }
  return { name, positions: Float64Array.from(positions), indices: Uint32Array.from(indices) };
}

function parseBinaryStl(buffer: Uint8Array, fallbackName: string): TriangleMesh {
  if (buffer.byteLength < 84) {
    throw new Error("Binary STL is missing its 80-byte header");
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const triCount = view.getUint32(80, true);
  const expected = 84 + triCount * 50;
  if (buffer.byteLength < expected) {
    throw new Error(`Binary STL truncated: expected ${expected} bytes, got ${buffer.byteLength}`);
  }
  const positions = new Float64Array(triCount * 9);
  const indices = new Uint32Array(triCount * 3);
  let p = 0;
  for (let t = 0; t < triCount; t += 1) {
    const base = 84 + t * 50 + 12;
    for (let v = 0; v < 3; v += 1) {
      const o = base + v * 12;
      positions[p] = view.getFloat32(o, true);
      positions[p + 1] = view.getFloat32(o + 4, true);
      positions[p + 2] = view.getFloat32(o + 8, true);
      indices[t * 3 + v] = t * 3 + v;
      p += 3;
    }
  }
  return { name: fallbackName, positions, indices };
}

export function encodeAsciiStl(meshes: TriangleMesh[]): string {
  return meshes
    .map((mesh) => {
      const lines = [`solid ${mesh.name}`];
      for (let t = 0; t < mesh.indices.length; t += 3) {
        const pts = [0, 1, 2].map((k) => {
          const i = mesh.indices[t + k]! * 3;
          return `${mesh.positions[i]} ${mesh.positions[i + 1]} ${mesh.positions[i + 2]}`;
        });
        lines.push("  facet normal 0 0 0", "    outer loop");
        for (const pt of pts) lines.push(`      vertex ${pt}`);
        lines.push("    endloop", "  endfacet");
      }
      lines.push(`endsolid ${mesh.name}`);
      return lines.join("\n");
    })
    .join("\n");
}
