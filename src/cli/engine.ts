import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { analyzeCadFile } from "../cad/analyze";
import type { CadAnalysis, CadAnalyzeResult, MassOverrideSpec } from "../cad/types";
import { advisorFromCad, advisorFromParams, cadToPlant } from "../analysis/airframe";
import { compareMarkdown, compareRevisions } from "../analysis/compare";
import { sweepFailureEnvelope } from "../analysis/envelope";
import { buildVerdict, type DesignVerdict } from "../analysis/verdict";
import { runDesignCheck } from "../advisor";
import { exportHandoff, isExportFormat, type ExportFormat, type ExportResult } from "../export";
import { DEFAULT_PARAMS } from "../sim/params";
import { digestFromVerdict } from "../ui/digest";
import { serializeConfig, defaultConfig } from "../ui/urlConfig";

export interface EngineFlags {
  specPath?: string;
  specPathA?: string;
  specPathB?: string;
  markdown?: boolean;
  cadPath?: string;
  units?: "mm" | "cm" | "m" | "in";
  frame?: "z-up" | "y-up";
  baseUrl?: string;
  envelope?: boolean;
  designPath?: string;
  analysisPath?: string;
  format?: ExportFormat;
  outDir?: string;
}

export async function loadSpec(path: string | undefined): Promise<MassOverrideSpec | undefined> {
  if (!path) return undefined;
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as MassOverrideSpec;
}

export async function analyzeCadPath(path: string, flags: EngineFlags): Promise<CadAnalyzeResult> {
  const spec = await loadSpec(flags.specPath);
  return analyzeCadFile(async (file) => new Uint8Array(await readFile(file)), path, {
    spec,
    units: flags.units,
    frame: flags.frame,
  });
}

export async function runStress(flags: EngineFlags) {
  if (flags.cadPath) {
    const cad = await requireCad(flags.cadPath, flags);
    return { cad, report: runDesignCheck(advisorFromCad(cad)) };
  }
  const spec = await loadSpec(flags.specPath);
  const params = {
    ...DEFAULT_PARAMS,
    mass: spec?.totalMassKg ?? DEFAULT_PARAMS.mass,
    maxThrustPerRotor: spec?.maxThrustPerMotorN ? spec.maxThrustPerMotorN * 2 : DEFAULT_PARAMS.maxThrustPerRotor,
    motorTau: spec?.escTauS ?? DEFAULT_PARAMS.motorTau,
  };
  return {
    cad: null,
    report: runDesignCheck(advisorFromParams(params)),
  };
}

export async function runEnvelope(flags: EngineFlags) {
  const cad = flags.cadPath ? await requireCad(flags.cadPath, flags) : null;
  const plant = cad ? cadToPlant(cad) : DEFAULT_PARAMS;
  return { cad, envelope: sweepFailureEnvelope(plant) };
}

export async function runSuggest(flags: EngineFlags) {
  const cad = flags.cadPath ? await requireCad(flags.cadPath, flags) : syntheticCad();
  const verdict = buildVerdict(cad, { includeEnvelope: flags.envelope ?? false, includeStress: true });
  return { cad, verdict };
}

export async function runCompare(cadA: string, cadB: string, flags: EngineFlags) {
  const a = await requireCad(cadA, { ...flags, specPath: flags.specPathA ?? flags.specPath });
  const b = await requireCad(cadB, { ...flags, specPath: flags.specPathB ?? flags.specPath });
  const report = compareRevisions(a, b);
  return { ...report, markdown: compareMarkdown(report) };
}

export async function runReplayUrl(flags: EngineFlags) {
  const { cad, verdict } = await runSuggest({ ...flags, envelope: false });
  const url = buildReplayUrl(verdict, flags.baseUrl ?? "http://localhost:5173/");
  return { cad, verdict, url };
}

export async function runExport(flags: EngineFlags): Promise<ExportResult> {
  if (!flags.format || !isExportFormat(flags.format)) {
    throw new Error("export requires --format ardupilot-params|gazebo-sdf|all");
  }
  const design = flags.designPath ? ((await loadJson(flags.designPath)) as Record<string, unknown>) : undefined;
  const analysis = flags.analysisPath
    ? ((await loadJson(flags.analysisPath)) as Record<string, unknown>)
    : flags.cadPath
      ? await requireCad(flags.cadPath, flags)
      : undefined;
  if (!design && !analysis) {
    throw new Error("export requires --cad, --analysis, or --design");
  }
  const result = exportHandoff({
    format: flags.format,
    design,
    analysis,
  });
  if (flags.outDir && result.ok) {
    result.files = await writeExportFiles(flags.outDir, result);
  }
  return result;
}

export async function persistExportResult(result: ExportResult, outDir: string): Promise<ExportResult> {
  if (result.ok) result.files = await writeExportFiles(outDir, result);
  return result;
}

async function loadJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

async function writeExportFiles(outDir: string, result: ExportResult): Promise<Record<string, string>> {
  await mkdir(outDir, { recursive: true });
  const files: Record<string, string> = {};
  if (result.ardupilot) {
    files.param = join(outDir, "ardupilot.param");
    files.metadata = join(outDir, "ardupilot.json");
    await writeFile(files.param, result.ardupilot.param, "utf8");
    await writeFile(files.metadata, `${JSON.stringify(result.ardupilot.metadata, null, 2)}\n`, "utf8");
  }
  if (result.gazebo) {
    files.sdf = join(outDir, "gazebo.sdf");
    await writeFile(files.sdf, result.gazebo.sdf, "utf8");
  }
  return files;
}

export function buildReplayUrl(verdict: DesignVerdict, baseUrl: string): string {
  const cfg = defaultConfig();
  cfg.mode = "replay";
  cfg.vehicle = "custom";
  cfg.params = { ...verdict.plant };
  cfg.gains = advisorFromParams(verdict.plant).gains;
  const query = serializeConfig(cfg);
  const extra = new URLSearchParams();
  extra.set("verdict", verdict.verdict);
  extra.set("layout", verdict.layout);
  extra.set("twr", verdict.hoverTwr.toFixed(3));
  extra.set("summary", verdict.summary);
  const digest = digestFromVerdict(verdict);
  extra.set("cg", digest.cgStatus);
  extra.set("worst", digest.worstCase);
  const root = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return `${root}?${query}&${extra.toString()}`;
}

export function toMarkdown(title: string, payload: unknown): string {
  return `# ${title}\n\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\`\n`;
}

async function requireCad(path: string, flags: EngineFlags): Promise<CadAnalysis> {
  const result = await analyzeCadPath(path, flags);
  if (!result.ok) {
    const hint = result.hint ? ` ${result.hint}` : "";
    throw new Error(`${result.error}${hint}`);
  }
  return result;
}

function syntheticCad(): CadAnalysis {
  return {
    ok: true,
    source: "default-trainer",
    format: "stl",
    unitsDetected: "m",
    unitsSource: "explicit",
    outputUnits: { length: "m", mass: "kg", inertia: "kg·m²" },
    unitsNote:
      "unitsDetected is the source CAD length unit. All reported geometry, centroids, volumes, and inertia tensors are SI (metres, kg, kg·m²).",
    frame: "z-up",
    layout: "quadrotor",
    layoutEvidence: ["default trainer plant"],
    parts: [],
    assembly: {
      massKg: DEFAULT_PARAMS.mass,
      volumeM3: 0.001,
      centroid: { x: 0, y: 0, z: 0 },
      inertiaCg: [
        [DEFAULT_PARAMS.inertia, 0, 0],
        [0, DEFAULT_PARAMS.inertia, 0],
        [0, 0, DEFAULT_PARAMS.inertia],
      ],
      boundingBox: { min: { x: -0.17, y: -0.17, z: -0.04 }, max: { x: 0.17, y: 0.17, z: 0.04 } },
      uniformDensity: false,
      densityKgM3: null,
    },
    rotors: [
      { name: "motor1", position: { x: 0.17, y: 0.17, z: 0 }, spin: 1 },
      { name: "motor2", position: { x: -0.17, y: 0.17, z: 0 }, spin: -1 },
      { name: "motor3", position: { x: -0.17, y: -0.17, z: 0 }, spin: 1 },
      { name: "motor4", position: { x: 0.17, y: -0.17, z: 0 }, spin: -1 },
    ],
    propulsion: {
      maxThrustPerMotorN: DEFAULT_PARAMS.maxThrustPerRotor,
      propDiameterM: 0.254,
      propDiameterSource: "default",
      escTauS: DEFAULT_PARAMS.motorTau,
      pusherMaxThrustN: 12,
      wingCLMax: 1.2,
    },
    warnings: [],
    unmatchedPartMassKeys: [],
  };
}

