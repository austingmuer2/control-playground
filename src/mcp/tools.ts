import {
  analyzeCadPath,
  persistExportResult,
  runCompare,
  runEnvelope,
  runExport,
  runReplayUrl,
  runStress,
  runSuggest,
} from "../cli/engine";
import { exportHandoff, isExportFormat } from "../export";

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
  {
    name: "export_handoff",
    description:
      "Call export_handoff with a design config, analyzed CAD result, or CAD path plus format ardupilot-params|gazebo-sdf|all. Returns a pre-SITL ArduPilot .param stub, JSON metadata, and/or Gazebo SDF snippet, or a structured validation_status failure when mass, CG, inertia, rotors, units, or frames are missing or non-physical.",
    inputSchema: {
      type: "object",
      required: ["format"],
      properties: {
        format: { type: "string", enum: ["ardupilot-params", "gazebo-sdf", "all"] },
        cad: { type: "string", description: "CAD path to analyze before export" },
        specPath: { type: "string" },
        design: {
          type: "object",
          description:
            "Design config. Fields: massKg, cg {x,y,z}, inertiaCg 3x3, rotors [{name, position {x,y,z}, spin 1|-1|cw|ccw}], layout, frame flu|enu|frd|ned|z-up|y-up, units {length mm|cm|m|in, mass kg|g, inertia kg*m^2|kg*mm^2|g*mm^2|kg*cm^2}, maxThrustPerMotorN, propDiameterM, source.",
          properties: {
            massKg: { type: "number" },
            cg: {
              type: "object",
              properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } },
            },
            inertiaCg: { type: "array", description: "3x3 inertia tensor about the CG" },
            rotors: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  position: {
                    type: "object",
                    properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } },
                  },
                  spin: { description: "1 or ccw, or -1 or cw" },
                },
              },
            },
            layout: {
              type: "string",
              enum: ["quadrotor", "hexrotor", "octorotor", "quadplane_vtol", "tailsitter_vtol", "fixed-wing", "unknown"],
            },
            frame: { type: "string", enum: ["flu", "enu", "frd", "ned", "z-up", "y-up"] },
            units: {
              type: "object",
              properties: {
                length: { type: "string", enum: ["mm", "cm", "m", "in"] },
                mass: { type: "string", enum: ["kg", "g"] },
                inertia: { type: "string", enum: ["kg*m^2", "kg*mm^2", "g*mm^2", "kg*cm^2"] },
              },
            },
            maxThrustPerMotorN: { type: "number" },
            propDiameterM: { type: "number" },
            source: { type: "string" },
          },
        },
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
    const outDir = typeof args.outDir === "string" ? args.outDir : undefined;
    if (args.design || args.analysis) {
      const result = exportHandoff({
        format: args.format,
        design: isRecord(args.design) ? args.design : undefined,
        analysis: isRecord(args.analysis) ? args.analysis : undefined,
      });
      return outDir ? persistExportResult(result, outDir) : result;
    }
    return runExport({
      format: args.format,
      cadPath: cad,
      specPath,
      outDir,
    });
  }
  throw new Error(`Unknown tool ${name}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
