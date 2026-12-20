import type { CadError } from "./types";

export function iptError(filename: string): CadError {
  return {
    ok: false,
    code: "IPT_PROPRIETARY",
    error: `${filename} is an Autodesk Inventor .ipt file. IPT is a proprietary binary format and cannot be parsed without Inventor.`,
    hint: "Export a STEP file from Inventor, then re-run the analyzer on the .step file.",
    exportSteps: [
      "Open the part or assembly in Autodesk Inventor",
      "File -> Export -> CAD Format -> STEP",
      "Set Save as type to STEP (*.stp, *.step)",
      "Save, then run analyze-cad on the exported .step file",
    ],
  };
}
