import type { TriangleMesh } from "./types";

export function parseObj(text: string, fallbackName = "mesh"): TriangleMesh[] {
  const positions: number[] = [];
  const groups = new Map<string, number[]>();
  let current = fallbackName;
  groups.set(current, []);

  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    const tag = parts[0];
    if (tag === "v" && parts.length >= 4) {
      positions.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    } else if (tag === "o" || tag === "g") {
      current = parts.slice(1).join(" ") || fallbackName;
      if (!groups.has(current)) groups.set(current, []);
    } else if (tag === "f" && parts.length >= 4) {
      const idx = parts.slice(1).map((token) => parseIndex(token, positions.length / 3));
      const bucket = groups.get(current)!;
      for (let i = 1; i < idx.length - 1; i += 1) {
        bucket.push(idx[0]!, idx[i]!, idx[i + 1]!);
      }
    }
  }

  const meshes: TriangleMesh[] = [];
  for (const [name, indices] of groups) {
    if (indices.length === 0) continue;
    meshes.push({
      name,
      positions: Float64Array.from(positions),
      indices: Uint32Array.from(indices),
    });
  }
  if (meshes.length === 0) {
    throw new Error("OBJ contained no faces");
  }
  return meshes;
}

function parseIndex(token: string, vertexCount: number): number {
  const raw = token.split("/")[0];
  const n = Number(raw);
  if (!Number.isFinite(n) || n === 0) {
    throw new Error(`Invalid OBJ index "${token}"`);
  }
  return n > 0 ? n - 1 : vertexCount + n;
}
