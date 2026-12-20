import { analyzeCadPath, runCompare, runEnvelope, runReplayUrl, runStress, runSuggest } from "../cli/engine";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpTool[] = [
  {
    name: "analyze_airframe",
    description: "Parse a .step/.stp/.stl/.obj/.glb airframe, extract mass/CG/inertia, detect layout, and optionally apply a mass/propulsion spec.",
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
    description: "Run the headless 4-test Design Check (nominal, gust, battery sag, motor loss) on PID/LQR/MPC.",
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
    description: "Binary-search wind gust, payload, battery sag, and motor-loss breaking points across PID, LQR, and MPC.",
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
    description: "Return a pass/warn/fail verdict, ranked physical chokepoints, and quantified design-change suggestions.",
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
    description: "Run analysis, stress-suite, and failure-envelope on two CAD revisions and return a deterministic diff of mass, T/W, static margin, clearance, gust/sag ceilings, stress score, and verdict.",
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
    description: "Build a visual replay URL (?mode=replay) for the Verdict + Flight Arena viewer.",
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
