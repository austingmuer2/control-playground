import type { CascadeGains } from "../control/gains";
import type { LqrWeights } from "../control/lqr";
import type { MpcWeights } from "../control/mpc";
import type { ControllerId } from "../control/types";
import type { FaultConfig } from "../sim/faults";
import type { QuadParams } from "../sim/types";

export type StressTestId = "nominal" | "gust" | "sag" | "motor";
export type CheckGrade = "pass" | "warn" | "fail";
export type DesignClass = "Healthy Design" | "Tuning Limit" | "Hardware Choke Point";

export interface ControllerTestMetrics {
  controller: ControllerId;
  grade: CheckGrade;
  overshootPct: number;
  settlingTime: number | null;
  peakTiltDeg: number;
  saturationPct: number;
  steadyStateError: number;
  crashed: boolean;
  diverged: boolean;
}

export interface StressTestResult {
  id: StressTestId;
  name: string;
  grade: CheckGrade;
  controllers: ControllerTestMetrics[];
}

export interface SuggestedFix {
  id: string;
  title: string;
  change: string;
  why: string;
  apply: AdvisorPatch;
}

export interface AdvisorPatch {
  params?: Partial<QuadParams>;
  gains?: CascadeGains;
  autoScalePid?: boolean;
}

export interface AdvisorInput {
  params: QuadParams;
  gains: CascadeGains;
  lqr: LqrWeights;
  mpc: MpcWeights;
  faults: FaultConfig;
  propDiameterM?: number;
  massFloorKg?: number;
  rotorCount?: number;
}

export interface StressSuiteReport {
  elapsedMs: number;
  classification: DesignClass;
  passingTests: number;
  tests: StressTestResult[];
  fixes: SuggestedFix[];
  hoverTwr: number;
}
