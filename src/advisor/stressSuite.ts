import { hoverTwr } from "../analysis/chokepoints";
import { hasHoverAero, hoverGustLoads } from "../analysis/hoverAero";
import { cloneFaults, DEFAULT_FAULTS } from "../sim/faults";
import { LockstepArena } from "../sim/lockstep";
import { stressHorizonScale } from "./scaleControllers";
import type { AdvisorInput, CheckGrade, ControllerTestMetrics, StressTestId, StressTestResult } from "./types";

const TARGET = { x: 1.4, z: 3.3 };

interface TestSpec {
  id: StressTestId;
  name: string;
  horizon: number;
  faults: Partial<AdvisorInput["faults"]>;
  gust?: { strength: number; directionRad: number; at: number };
}

const TESTS: TestSpec[] = [
  { id: "nominal", name: "Nominal Step Response", horizon: 3.6, faults: {} },
  {
    id: "gust",
    name: "Crosswind Gust Rejection",
    horizon: 3.6,
    faults: {},
    gust: { strength: 3.2, directionRad: 0, at: 0.55 },
  },
  { id: "sag", name: "20% Battery Voltage Sag", horizon: 4.4, faults: { batterySag: 0.2, motorLag: true } },
  {
    id: "motor",
    name: "35% Motor Thrust Loss",
    horizon: 7.0,
    faults: { motorSide: "right", motorLoss: 0.35, motorLag: true },
  },
];

function gradeController(metrics: ControllerTestMetrics, testId: StressTestId): CheckGrade {
  if (metrics.crashed || metrics.diverged || metrics.steadyStateError > 0.4) {
    return "fail";
  }
  if (metrics.steadyStateError > 0.28) {
    return "fail";
  }
  if (metrics.steadyStateError > 0.16) {
    return "warn";
  }
  if (testId === "nominal" && metrics.overshootPct > 45) {
    return "warn";
  }
  return "pass";
}

function gradeTest(controllers: ControllerTestMetrics[]): CheckGrade {
  const passing = controllers.filter((row) => row.grade === "pass" && !row.crashed && !row.diverged).length;
  const failing = controllers.filter((row) => row.grade === "fail" || row.crashed || row.diverged).length;
  if (passing >= 2) return "pass";
  if (passing >= 1) return "warn";
  if (failing >= 2) return "fail";
  return "warn";
}

function runOne(arena: LockstepArena, input: AdvisorInput, spec: TestSpec): StressTestResult {
  const faults = {
    ...cloneFaults(DEFAULT_FAULTS),
    motorLag: input.params.motorTau > 1e-4,
    ...spec.faults,
  };
  arena.restartFlight();
  arena.setFaults(faults);
  arena.setTarget(TARGET.x, TARGET.z);

  const steps = Math.round(spec.horizon / arena.dt);
  const gustStep = spec.gust ? Math.round(spec.gust.at / arena.dt) : -1;
  const minSteps = Math.round(2.0 / arena.dt);

  for (let i = 0; i < steps; i += 1) {
    if (i === gustStep && spec.gust) {
      if (hasHoverAero(input.params)) {
        const loads = hoverGustLoads(input.params, 8);
        arena.triggerGustLoads(loads.fx, loads.fz, loads.torque ?? 0);
      } else {
        arena.triggerGust(spec.gust.strength, spec.gust.directionRad);
      }
    }
    arena.step();
    if (i > minSteps && i % 24 === 0) {
      const snap = arena.snapshot();
      const recovered = snap.agents.filter(
        (agent) =>
          !agent.crashed &&
          !agent.diverged &&
          (agent.metrics.steadyStateError ?? 1) < 0.16 &&
          Math.abs(agent.state.vx) < 0.15 &&
          Math.abs(agent.state.vz) < 0.15,
      ).length;
      if (recovered === snap.agents.length) break;
    }
  }

  const snap = arena.snapshot();
  const controllers: ControllerTestMetrics[] = snap.agents.map((agent) => {
    const row: ControllerTestMetrics = {
      controller: agent.id,
      grade: "pass",
      overshootPct: agent.metrics.overshootPct ?? 0,
      settlingTime: agent.metrics.settlingTime,
      peakTiltDeg: agent.metrics.peakTiltDeg ?? 0,
      saturationPct: agent.saturationFraction * 100,
      steadyStateError: agent.metrics.steadyStateError ?? 0,
      crashed: agent.crashed,
      diverged: agent.diverged,
    };
    row.grade = gradeController(row, spec.id);
    return row;
  });

  return {
    id: spec.id,
    name: spec.name,
    grade: gradeTest(controllers),
    controllers,
  };
}

export function runStressSuite(input: AdvisorInput): { tests: StressTestResult[]; elapsedMs: number; hoverTwr: number } {
  const t0 = nowMs();
  const arena = new LockstepArena({
    params: input.params,
    controllers: ["pid", "lqr", "mpc"],
    seed: 21,
    dt: 1 / 120,
    gains: input.gains,
    lqr: input.lqr,
    mpc: input.mpc,
  });
  const horizonScale = stressHorizonScale(input.params);
  const tests = TESTS.map((spec) => runOne(arena, input, { ...spec, horizon: spec.horizon * horizonScale }));
  return {
    tests,
    elapsedMs: nowMs() - t0,
    hoverTwr: hoverTwr(input.params),
  };
}

export function countPassingTests(tests: StressTestResult[]): number {
  return tests.filter((test) => test.grade === "pass").length;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
