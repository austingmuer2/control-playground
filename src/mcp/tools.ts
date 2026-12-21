import { analyzeCadPath, runCompare, runEnvelope, runReplayUrl, runStress, runSuggest } from "../cli/engine";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpTool[] = [
  {
    name: "analyze_airframe",
    description:
      "Call first when you receive a .step/.stp/.stl/.obj/.glb CAD path and need pre-SITL geometry checks. Returns mass, CG, inertia, layout, rotors, static pitch margin, prop clearance, units, and warnings.",
    inputSchema: {
      type: "object",
      required: ["path"],
      properties: {
        path: { type: "string", description: "Filesystem path to the CAD file" },
        specPath: { type: "string", description: "Optional mass & propulsion override JSON" },
        units: { type: "string", enum: ["mm", "cm", "m", "in"] },
      },
    },
  },
  {
    name: "run_stress_suite",
    description:
      "Call after analyze_airframe when you need control-robustness sweep results before SITL. Returns the 4-test PID/LQR/MPC Design Check for nominal, gust, battery sag, and motor loss, including classification and per-test grades.",
    inputSchema: {
      type: "object",
      properties: {
        cad: { type: "string" },
        specPath: { type: "string" },
      },
    },
  },
  {
    name: "find_failure_envelope",
    description:
      "Call after the stress suite when you need worst-case breaking points rather than a single gust or fault. Returns binary-searched gust, payload, battery-sag, and motor-loss ceilings for PID, LQR, and MPC.",
    inputSchema: {
      type: "object",
      properties: {
        cad: { type: "string" },
        specPath: { type: "string" },
      },
    },
  },
  {
    name: "suggest_design_changes",
    description:
      "Call when you need the machine-readable verdict to report to the user. Returns pass/warn/fail, a plain-English summary, ranked physical chokepoints, hover T/W, and quantified design-change suggestions.",
    inputSchema: {
      type: "object",
      properties: {
        cad: { type: "string" },
        specPath: { type: "string" },
        envelope: { type: "boolean" },
      },
    },
  },
  {
    name: "compare_revisions",
    description:
      "Call when two CAD revisions exist and you must decide whether the new airframe improved or regressed. Returns a deterministic diff of mass, T/W, static margin, clearance, gust/sag ceilings, stress score, and verdict, plus improved/regressed/unchanged lists.",
    inputSchema: {
      type: "object",
      required: ["pathA", "pathB"],
      properties: {
        pathA: { type: "string" },
        pathB: { type: "string" },
        specPathA: { type: "string" },
        specPathB: { type: "string" },
        units: { type: "string", enum: ["mm", "cm", "m", "in"] },
      },
    },
  },
  {
    name: "get_replay_url",
    description:
      "Call last when a human reviewer needs a browser link. Returns a ?mode=replay URL whose Design Digest shows Pass/Warn/Fail, thrust margin, CG status, worst gust/fault result, and a short takeaway.",
    inputSchema: {
      type: "object",
      properties: {
        cad: { type: "string" },
        specPath: { type: "string" },
        baseUrl: { type: "string" },
      },
    },
  },
];

export async function callMcpTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const specPath = typeof args.specPath === "string" ? args.specPath : undefined;
  const cad = typeof args.cad === "string" ? args.cad : typeof args.path === "string" ? args.path : undefined;
  if (name === "analyze_airframe") {
    if (!cad) throw new Error("analyze_airframe requires path");
    return analyzeCadPath(cad, {
      specPath,
      units: args.units as "mm" | "cm" | "m" | "in" | undefined,
    });
  }
  if (name === "run_stress_suite") return runStress({ cadPath: cad, specPath });
  if (name === "find_failure_envelope") return runEnvelope({ cadPath: cad, specPath });
  if (name === "suggest_design_changes") {
    return runSuggest({ cadPath: cad, specPath, envelope: Boolean(args.envelope) });
  }
  if (name === "compare_revisions") {
    const pathA = typeof args.pathA === "string" ? args.pathA : typeof args.cadA === "string" ? args.cadA : undefined;
    const pathB = typeof args.pathB === "string" ? args.pathB : typeof args.cadB === "string" ? args.cadB : undefined;
    if (!pathA || !pathB) throw new Error("compare_revisions requires pathA and pathB");
    return runCompare(pathA, pathB, {
      specPathA: typeof args.specPathA === "string" ? args.specPathA : specPath,
      specPathB: typeof args.specPathB === "string" ? args.specPathB : specPath,
      units: args.units as "mm" | "cm" | "m" | "in" | undefined,
    });
  }
  if (name === "get_replay_url") {
    return runReplayUrl({
      cadPath: cad,
      specPath,
      baseUrl: typeof args.baseUrl === "string" ? args.baseUrl : undefined,
    });
  }
  throw new Error(`Unknown tool ${name}`);
}
