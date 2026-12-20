import type { TriangleMesh } from "./types";

const meshesByCad = new WeakMap<object, TriangleMesh[]>();

export function storeCadMeshes(cad: object, meshes: TriangleMesh[]): void {
  meshesByCad.set(cad, meshes);
}

export function cadMeshes(cad: object): TriangleMesh[] | undefined {
  return meshesByCad.get(cad);
}
