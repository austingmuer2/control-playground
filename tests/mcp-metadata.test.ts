import { describe, expect, it } from "vitest";
import { MCP_TOOLS } from "../src/mcp/tools";
import { handleRpc } from "../src/mcp/server";

const REQUIRED_TOOLS = [
  "analyze_airframe",
  "run_stress_suite",
  "find_failure_envelope",
  "suggest_design_changes",
  "compare_revisions",
  "get_replay_url",
  "export_handoff",
] as const;

describe("MCP tool metadata", () => {
  it("lists every current handoff tool with a unique name", () => {
    const names = MCP_TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of REQUIRED_TOOLS) {
      expect(names).toContain(name);
    }
  });

  it("gives every MCP tool an action-oriented when-to-call and returns description", () => {
    expect(MCP_TOOLS.length).toBeGreaterThanOrEqual(REQUIRED_TOOLS.length);
    for (const tool of MCP_TOOLS) {
      expect(tool.name).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(tool.description.trim().length).toBeGreaterThanOrEqual(90);
      expect(tool.description).toMatch(/\bCall\b/);
      expect(tool.description).toMatch(/\bReturns\b/);
      expect(tool.inputSchema).toMatchObject({ type: "object" });
      expect(tool.inputSchema).toHaveProperty("properties");
    }
  });

  it("exposes the same complete metadata through tools/list", async () => {
    const listed = await handleRpc({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (listed?.result as { tools: typeof MCP_TOOLS }).tools;
    expect(tools).toHaveLength(MCP_TOOLS.length);
    for (const tool of tools) {
      expect(tool.description).toMatch(/\bCall\b/);
      expect(tool.description).toMatch(/\bReturns\b/);
    }
  });
});
