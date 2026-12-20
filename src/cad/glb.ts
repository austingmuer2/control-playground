import type { TriangleMesh } from "./types";

interface GltfJson {
  meshes?: Array<{
    name?: string;
    primitives: Array<{
      attributes: { POSITION?: number };
      indices?: number;
      mode?: number;
    }>;
  }>;
  accessors?: Array<{
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    type: string;
  }>;
  bufferViews?: Array<{
    buffer?: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
  }>;
  nodes?: Array<{ name?: string; mesh?: number }>;
}

export function parseGlb(buffer: Uint8Array): TriangleMesh[] {
  if (buffer.byteLength < 20) {
    throw new Error("GLB file is too small");
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) {
    throw new Error("Not a GLB file (missing glTF magic)");
  }
  let offset = 12;
  let json: GltfJson | null = null;
  let bin: Uint8Array | null = null;
  while (offset + 8 <= buffer.byteLength) {
    const chunkLen = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const end = start + chunkLen;
    if (end > buffer.byteLength) throw new Error("GLB chunk overruns file");
    if (chunkType === 0x4e4f534a) {
      json = JSON.parse(new TextDecoder().decode(buffer.subarray(start, end))) as GltfJson;
    } else if (chunkType === 0x004e4942) {
      bin = buffer.subarray(start, end);
    }
    offset = end;
  }
  if (!json) throw new Error("GLB missing JSON chunk");
  if (!bin) throw new Error("GLB missing BIN chunk");
  return meshesFromGltf(json, bin);
}

function meshesFromGltf(json: GltfJson, bin: Uint8Array): TriangleMesh[] {
  const meshes: TriangleMesh[] = [];
  const meshList = json.meshes ?? [];
  const nodeNames = new Map<number, string>();
  for (const node of json.nodes ?? []) {
    if (node.mesh !== undefined && node.name) nodeNames.set(node.mesh, node.name);
  }
  meshList.forEach((mesh, meshIndex) => {
    const name = mesh.name || nodeNames.get(meshIndex) || `mesh${meshIndex + 1}`;
    const positions: number[] = [];
    const indices: number[] = [];
    for (const prim of mesh.primitives) {
      if ((prim.mode ?? 4) !== 4) continue;
      const posAcc = prim.attributes.POSITION;
      if (posAcc === undefined) continue;
      const pos = readAccessor(json, bin, posAcc);
      const base = positions.length / 3;
      for (let i = 0; i < pos.length; i += 1) positions.push(pos[i]!);
      if (prim.indices !== undefined) {
        const idx = readAccessor(json, bin, prim.indices);
        for (const value of idx) indices.push(base + value);
      } else {
        const count = pos.length / 3;
        for (let i = 0; i < count; i += 1) indices.push(base + i);
      }
    }
    if (indices.length > 0) {
      meshes.push({ name, positions: Float64Array.from(positions), indices: Uint32Array.from(indices) });
    }
  });
  if (meshes.length === 0) throw new Error("GLB contained no triangle meshes");
  return meshes;
}

function readAccessor(json: GltfJson, bin: Uint8Array, index: number): number[] {
  const acc = json.accessors?.[index];
  if (!acc) throw new Error(`Missing accessor ${index}`);
  const view = json.bufferViews?.[acc.bufferView ?? -1];
  if (!view) throw new Error(`Missing bufferView for accessor ${index}`);
  const componentSize = componentByteSize(acc.componentType);
  const comps = typeComponentCount(acc.type);
  const stride = view.byteStride ?? componentSize * comps;
  const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out: number[] = [];
  const data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < acc.count; i += 1) {
    const o = start + i * stride;
    for (let c = 0; c < comps; c += 1) {
      out.push(readComponent(data, o + c * componentSize, acc.componentType));
    }
  }
  return out;
}

function componentByteSize(componentType: number): number {
  if (componentType === 5120 || componentType === 5121) return 1;
  if (componentType === 5122 || componentType === 5123) return 2;
  if (componentType === 5125 || componentType === 5126) return 4;
  throw new Error(`Unsupported accessor componentType ${componentType}`);
}

function typeComponentCount(type: string): number {
  if (type === "SCALAR") return 1;
  if (type === "VEC2") return 2;
  if (type === "VEC3") return 3;
  if (type === "VEC4") return 4;
  throw new Error(`Unsupported accessor type ${type}`);
}

function readComponent(view: DataView, offset: number, componentType: number): number {
  if (componentType === 5126) return view.getFloat32(offset, true);
  if (componentType === 5125) return view.getUint32(offset, true);
  if (componentType === 5123) return view.getUint16(offset, true);
  if (componentType === 5122) return view.getInt16(offset, true);
  if (componentType === 5121) return view.getUint8(offset);
  if (componentType === 5120) return view.getInt8(offset);
  throw new Error(`Unsupported componentType ${componentType}`);
}

/** Minimal GLB writer used by tests: one named mesh, float32 positions, uint16 indices. */
export function encodeGlb(mesh: TriangleMesh): Uint8Array {
  const positions = new Float32Array(mesh.positions.length);
  for (let i = 0; i < mesh.positions.length; i += 1) positions[i] = mesh.positions[i]!;
  const indices = new Uint16Array(mesh.indices.length);
  for (let i = 0; i < mesh.indices.length; i += 1) indices[i] = mesh.indices[i]!;
  const posBytes = new Uint8Array(positions.buffer);
  const idxOffset = align4(posBytes.byteLength);
  const bin = new Uint8Array(align4(idxOffset + indices.byteLength));
  bin.set(posBytes, 0);
  bin.set(new Uint8Array(indices.buffer), idxOffset);

  const json = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.byteLength, target: 34962 },
      { buffer: 0, byteOffset: idxOffset, byteLength: indices.byteLength, target: 34963 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: positions.length / 3,
        type: "VEC3",
        min: minMax(mesh).min,
        max: minMax(mesh).max,
      },
      { bufferView: 1, componentType: 5123, count: indices.length, type: "SCALAR" },
    ],
    meshes: [{ name: mesh.name, primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    nodes: [{ name: mesh.name, mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  const jsonBytes = padJson(new TextEncoder().encode(JSON.stringify(json)));
  const total = 12 + 8 + jsonBytes.byteLength + 8 + bin.byteLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  const binHeader = 20 + jsonBytes.byteLength;
  view.setUint32(binHeader, bin.byteLength, true);
  view.setUint32(binHeader + 4, 0x004e4942, true);
  out.set(bin, binHeader + 8);
  return out;
}

function minMax(mesh: TriangleMesh): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      min[k] = Math.min(min[k]!, mesh.positions[i + k]!);
      max[k] = Math.max(max[k]!, mesh.positions[i + k]!);
    }
  }
  return { min, max };
}

function align4(n: number): number {
  return (n + 3) & ~3;
}

function padJson(bytes: Uint8Array): Uint8Array {
  const padded = align4(bytes.byteLength);
  if (padded === bytes.byteLength) return bytes;
  const out = new Uint8Array(padded);
  out.set(bytes);
  out.fill(0x20, bytes.byteLength);
  return out;
}
