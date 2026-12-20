import type { DesignClass, StressTestResult } from "./types";

export function classifyDesign(hoverTwr: number, tests: StressTestResult[]): DesignClass {
  const anyFail = tests.some((test) => test.grade === "fail");
  const anyWarn = tests.some((test) => test.grade === "warn");
  const crashed = tests.some((test) => test.controllers.some((row) => row.crashed || row.diverged));

  if (hoverTwr < 1.2 || (hoverTwr < 1.6 && (anyFail || crashed))) {
    return "Hardware Choke Point";
  }
  if (!anyFail && !anyWarn) {
    return "Healthy Design";
  }
  if (hoverTwr >= 1.6) {
    return "Tuning Limit";
  }
  const anyControllerPassed = tests.some((test) => test.controllers.some((row) => row.grade === "pass" && !row.crashed && !row.diverged));
  if (anyControllerPassed) {
    return "Tuning Limit";
  }
  return "Hardware Choke Point";
}
