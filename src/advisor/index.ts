import { classifyDesign } from "./classify";
import { suggestFixes } from "./fixes";
import { countPassingTests, runStressSuite } from "./stressSuite";
import type { AdvisorInput, StressSuiteReport } from "./types";

export function runDesignCheck(input: AdvisorInput): StressSuiteReport {
  const suite = runStressSuite(input);
  const classification = classifyDesign(suite.hoverTwr, suite.tests);
  return {
    elapsedMs: suite.elapsedMs,
    classification,
    passingTests: countPassingTests(suite.tests),
    tests: suite.tests,
    fixes: suggestFixes(input, classification, suite.tests),
    hoverTwr: suite.hoverTwr,
  };
}

export { autoScalePid } from "./pidScale";
export { flightStatusFromSnapshot, formatFlightStatus } from "./flightStatus";
export type { AdvisorInput, AdvisorPatch, DesignClass, StressSuiteReport, SuggestedFix } from "./types";
