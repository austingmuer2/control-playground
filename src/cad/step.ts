import occtimportjs from "occt-import-js";
import type { TriangleMesh } from "./types";

let occtPromise: ReturnType<typeof occtimportjs> | null = null;

async function loadOcct() {
  if (!occtPromise) occtPromise = occtimportjs();
  return occtPromise;
}

export async function parseStep(buffer: Uint8Array): Promise<TriangleMesh[]> {
  const occt = await loadOcct();
  const result = occt.ReadStepFile(buffer, { linearUnit: "millimeter" });
  if (!result.success || !result.meshes || result.meshes.length === 0) {
    throw new Error("OpenCASCADE could not tessellate this STEP file");
  }
  const names = collectMeshNames(result.root, result.meshes.length);
  return result.meshes.map((mesh, index) => {
    const positions = Float64Array.from(mesh.attributes.position.array);
    const indices = Uint32Array.from(mesh.index.array);
    return {
      name: names[index] || mesh.name || `solid${index + 1}`,
      positions,
      indices,
    };
  });
}

interface StepNode {
  name: string;
  meshes: number[];
  children: StepNode[];
}

function collectMeshNames(root: StepNode | undefined, count: number): string[] {
  const names = new Array<string>(count).fill("");
  if (!root) return names;
  const walk = (node: StepNode) => {
    for (const meshIndex of node.meshes) {
      if (!names[meshIndex]) names[meshIndex] = node.name;
    }
    for (const child of node.children) walk(child);
  };
  walk(root);
  return names;
}
