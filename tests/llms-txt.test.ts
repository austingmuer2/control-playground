import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const publicLlms = join(root, "public/llms.txt");
const repoLlms = join(root, "llms.txt");

function read(path: string): string {
  return readFileSync(path, "utf8");
}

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

  it("copies llms.txt into dist during the Vite build", () => {
    execFileSync("npx", ["vite", "build"], { cwd: root, stdio: "pipe" });
    const distLlms = join(root, "dist/llms.txt");
    expect(existsSync(distLlms)).toBe(true);
    expect(read(distLlms)).toBe(read(publicLlms));
  });

  it("keeps llms.txt at dist root for the GitHub Pages /control-playground/ subpath", () => {
    execFileSync("npx", ["vite", "build"], {
      cwd: root,
      stdio: "pipe",
      env: { ...process.env, GITHUB_PAGES: "true" },
    });
    expect(existsSync(join(root, "dist/llms.txt"))).toBe(true);
    expect(read(join(root, "dist/llms.txt"))).toBe(read(publicLlms));
    const html = read(join(root, "dist/index.html"));
    expect(html).toContain("/control-playground/");
    expect(html).not.toMatch(/src="\/assets\//);
  });
});
