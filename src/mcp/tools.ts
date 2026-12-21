import { analyzeCadPath, runCompare, runEnvelope, runExport, runReplayUrl, runStress, runSuggest } from "../cli/engine";
import { exportHandoff, isExportFormat } from "../export";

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
  {
    name: "export_handoff",
    description:
      "Export a validated design or CAD analysis as a pre-SITL ArduPilot .param stub and/or Gazebo SDF inertial snippet. Refuses missing or non-physical mass, CG, inertia, or rotor layout.",
    inputSchema: {
      type: "object",
      required: ["format"],
      properties: {
        format: { type: "string", enum: ["ardupilot-params", "gazebo-sdf", "all"] },
        cad: { type: "string", description: "CAD path to analyze before export" },
        specPath: { type: "string" },
        design: { type: "object", description: "Design config with mass, CG, inertia, and rotors" },
        analysis: { type: "object", description: "Previous analyze-cad / analyze_airframe JSON result" },
        outDir: { type: "string", description: "Optional directory for ardupilot.param, ardupilot.json, and gazebo.sdf" },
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
  if (name === "export_handoff") {
    if (!isExportFormat(args.format)) {
      throw new Error("export_handoff requires format ardupilot-params, gazebo-sdf, or all");
    }
    if (args.design || args.analysis) {
      return exportHandoff({
        format: args.format,
        design: isRecord(args.design) ? args.design : undefined,
        analysis: isRecord(args.analysis) ? args.analysis : undefined,
      });
    }
    return runExport({
      format: args.format,
      cadPath: cad,
      specPath,
      outDir: typeof args.outDir === "string" ? args.outDir : undefined,
    });
  }
  throw new Error(`Unknown tool ${name}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
