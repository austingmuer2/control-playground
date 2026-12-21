import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const root = process.cwd();
const publicLlms = join(root, "public/llms.txt");
const repoLlms = join(root, "llms.txt");
const tempDirs: string[] = [];

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function makeOutDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "cp-llms-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("llms.txt agent discoverability", () => {
  it("publishes public/llms.txt with the pre-SITL workflow and JSON examples", () => {
    expect(existsSync(publicLlms)).toBe(true);
    const text = read(publicLlms);
    expect(text.length).toBeGreaterThan(800);
    expect(text).toMatch(/control-playground/i);
    expect(text).toMatch(/pre-SITL/i);
    expect(text).toMatch(/CAD/i);
    expect(text).toMatch(/VTOL/i);
    expect(text.toLowerCase()).toMatch(/analyze\s*->\s*sweep\s*->\s*compare\s*->\s*export/);
    expect(text).toContain("analyze-cad");
    expect(text).toContain("stress-suite");
    expect(text).toContain("failure-envelope");
    expect(text).toContain("compare");
    expect(text).toContain("export");
    expect(text).toContain("--design");
    expect(text).toContain("--analysis");
    expect(text).toContain("--format");
    expect(text).toContain("ardupilot-params");
    expect(text).toContain("gazebo-sdf");
    expect(text).toContain("export_handoff");
    expect(text).toContain("analyze_airframe");
    expect(text).toContain("run_stress_suite");
    expect(text).toContain("find_failure_envelope");
    expect(text).toContain("compare_revisions");
    expect(text).toContain("```json");
    expect(text).toMatch(/"totalMassKg"/);
    expect(text).toMatch(/"verdict"/);
    expect(text).toMatch(/\?mode=replay/);
  });

  it("keeps the repo-root llms.txt aligned with the published guide", () => {
    expect(existsSync(repoLlms)).toBe(true);
    expect(read(repoLlms)).toBe(read(publicLlms));
  });

  it("copies llms.txt into a temporary Vite outDir without touching dist/", () => {
    const outDir = makeOutDir();
    const cliBefore = existsSync(join(root, "dist/cli.js"));
    const mcpBefore = existsSync(join(root, "dist/mcp-server.js"));
    execFileSync("npx", ["vite", "build", "--outDir", outDir, "--emptyOutDir"], { cwd: root, stdio: "pipe" });
    expect(existsSync(join(outDir, "llms.txt"))).toBe(true);
    expect(read(join(outDir, "llms.txt"))).toBe(read(publicLlms));
    expect(existsSync(join(root, "dist/cli.js"))).toBe(cliBefore);
    expect(existsSync(join(root, "dist/mcp-server.js"))).toBe(mcpBefore);
  });

  it("keeps llms.txt at the Pages outDir root for the /control-playground/ subpath", () => {
    const outDir = makeOutDir();
    execFileSync("npx", ["vite", "build", "--outDir", outDir, "--emptyOutDir"], {
      cwd: root,
      stdio: "pipe",
      env: { ...process.env, GITHUB_PAGES: "true" },
    });
    expect(existsSync(join(outDir, "llms.txt"))).toBe(true);
    expect(read(join(outDir, "llms.txt"))).toBe(read(publicLlms));
    const html = read(join(outDir, "index.html"));
    expect(html).toContain("/control-playground/");
    expect(html).not.toMatch(/src="\/assets\//);
  });
});
