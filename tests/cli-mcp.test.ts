import { execFileSync } from "node:child_process";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isDirectCliInvocation, parseArgs } from "../src/cli/index";
import { analyzeCadPath, runReplayUrl, runSuggest } from "../src/cli/engine";
import { callMcpTool, MCP_TOOLS } from "../src/mcp/tools";
import { handleRpc } from "../src/mcp/server";
import { encodeAsciiStl } from "../src/cad/stl";
import { boxMesh } from "./helpers/meshes";
import { parseConfig } from "../src/ui/urlConfig";

describe("CLI and MCP handoff", () => {
  it("runs the CLI through a node_modules/.bin-style symlink", () => {
    execFileSync("npm", ["run", "build:cli"], { stdio: "pipe" });
    const dir = mkdtempSync(join(tmpdir(), "cp-bin-"));
    const link = join(dir, "control-playground");
    symlinkSync(join(process.cwd(), "dist/cli.js"), link);
    expect(isDirectCliInvocation(link, new URL("../dist/cli.js", import.meta.url).href)).toBe(true);
    const out = execFileSync(process.execPath, [link, "help"], { encoding: "utf8" });
    expect(out).toContain("control-playground");
    expect(out).toContain("analyze-cad");
  });

  it("parses CLI flags for analyze-cad", () => {
    const parsed = parseArgs(["analyze-cad", "fixtures/cad/cube-10mm.step", "--spec", "spec.json", "--markdown"]);
    expect(parsed.command).toBe("analyze-cad");
    expect(parsed.positional[0]).toBe("fixtures/cad/cube-10mm.step");
    expect(parsed.flags.specPath).toBe("spec.json");
    expect(parsed.flags.markdown).toBe(true);
  });

  it("analyzes a CAD file and emits a replay URL with mode=replay", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cp-"));
    const stl = join(dir, "cube.stl");
    writeFileSync(stl, encodeAsciiStl([boxMesh("body", 0, 0, 0, 0.08, 0.08, 0.08)]));
    const spec = join(dir, "spec.json");
    writeFileSync(spec, JSON.stringify({ totalMassKg: 0.9, maxThrustPerMotorN: 7.5 }));
    const cad = await analyzeCadPath(stl, { specPath: spec, units: "m" });
    expect(cad.ok).toBe(true);
    const replay = await runReplayUrl({ cadPath: stl, specPath: spec, baseUrl: "http://localhost:5173/" });
    expect(replay.url).toContain("mode=replay");
    const parsed = parseConfig(replay.url.slice(replay.url.indexOf("?")));
    expect(parsed.mode).toBe("replay");
    const verdict = await runSuggest({ cadPath: stl, specPath: spec });
    expect(["pass", "warn", "fail"]).toContain(verdict.verdict.verdict);
  });

  it("exposes MCP tools and answers initialize/tools/list", async () => {
    expect(MCP_TOOLS.map((tool) => tool.name)).toEqual([
      "analyze_airframe",
      "run_stress_suite",
      "find_failure_envelope",
      "suggest_design_changes",
      "compare_revisions",
      "get_replay_url",
      "export_handoff",
    ]);
    const init = await handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect(init?.result).toMatchObject({ serverInfo: { name: "control-playground" } });
    const listed = await handleRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect((listed?.result as { tools: unknown[] }).tools).toHaveLength(7);
    expect(parseArgs(["compare", "a.obj", "b.obj", "--spec-a", "a.json", "--spec-b", "b.json", "--markdown"]).flags.specPathA).toBe("a.json");
    const cad = await callMcpTool("analyze_airframe", { path: "fixtures/cad/cube-10mm.step" });
    expect((cad as { ok: boolean }).ok).toBe(true);
  });
});
