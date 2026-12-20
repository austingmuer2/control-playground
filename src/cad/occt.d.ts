declare module "occt-import-js" {
  export interface OcctMesh {
    name: string;
    attributes: {
      position: { array: number[] };
      normal?: { array: number[] };
    };
    index: { array: number[] };
  }

  export interface OcctNode {
    name: string;
    meshes: number[];
    children: OcctNode[];
  }

  export interface OcctResult {
    success: boolean;
    root?: OcctNode;
    meshes?: OcctMesh[];
  }

  export interface OcctModule {
    ReadStepFile(content: Uint8Array, params: { linearUnit?: string } | null): OcctResult;
  }

  export default function occtimportjs(): Promise<OcctModule>;
}
