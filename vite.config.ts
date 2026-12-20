import { defineConfig } from "vitest/config";

const GITHUB_PAGES_BASE = "/control-playground/";

function appBase(): string {
  return process.env.GITHUB_PAGES === "true" ? GITHUB_PAGES_BASE : "/";
}

export default defineConfig({
  base: appBase(),
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
