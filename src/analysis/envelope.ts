import { autoScalePid } from "../advisor/pidScale";
import type { ControllerId } from "../control/types";
import { cloneFaults, DEFAULT_FAULTS } from "../sim/faults";
import { LockstepArena } from "../sim/lockstep";
import { PHYSICS_DT } from "../sim/params";
import type { QuadParams } from "../sim/types";

export type EnvelopeAxis = "gustMs" | "payloadKg" | "batterySag" | "motorLoss";

export interface EnvelopeOptions {
  iterations?: number;
  horizonS?: number;
  dt?: number;
}

export interface AxisBreakpoints {
  axis: EnvelopeAxis;
  unit: string;
  pid: number;
  lqr: number;
  mpc: number;
  furthest: ControllerId;
  furthestValue: number;
}

export interface EnvelopeReport {
  elapsedMs: number;
  dt: number;
  axes: AxisBreakpoints[];
  furthestController: ControllerId;
  notes: string[];
}

const AXES: Array<{ axis: EnvelopeAxis; unit: string; lo: number; hi: number }> = [
  { axis: "gustMs", unit: "m/s", lo: 0, hi: 14 },
  { axis: "payloadKg", unit: "kg", lo: 0, hi: 2.5 },
  { axis: "batterySag", unit: "fraction", lo: 0, hi: 0.6 },
  { axis: "motorLoss", unit: "fraction", lo: 0, hi: 0.8 },
];

export function sweepFailureEnvelope(params: QuadParams, options: EnvelopeOptions = {}): EnvelopeReport {
  const t0 = nowMs();
  const iterations = options.iterations ?? 7;
  const horizonS = options.horizonS ?? 2.0;
  const dt = options.dt ?? PHYSICS_DT;
  const axes = AXES.map((spec) => sweepAxis(params, spec, iterations, horizonS, dt));
  const furthestController = pickFurthest(axes);
  return {
    elapsedMs: nowMs() - t0,
    dt,
    axes,
    furthestController,
    notes: [
      "Each axis is binary-searched independently on the 240 Hz RK4 planar plant mapped from the CAD mass properties.",
      "A trial fails when the controller crashes, diverges, or misses the waypoint by more than 0.35 m.",
    ],
  };
}

function sweepAxis(
  params: QuadParams,
  spec: { axis: EnvelopeAxis; unit: string; lo: number; hi: number },
  iterations: number,
  horizonS: number,
  dt: number,
): AxisBreakpoints {
  const values: Record<ControllerId, number> = { pid: spec.lo, lqr: spec.lo, mpc: spec.lo };
  for (const controller of ["pid", "lqr", "mpc"] as const) {
    values[controller] = binarySearch(params, spec, controller, iterations, horizonS, dt);
  }
  const furthest = (["pid", "lqr", "mpc"] as const).reduce((best, id) => (values[id] > values[best] ? id : best), "pid");
  return {
    axis: spec.axis,
    unit: spec.unit,
    pid: values.pid,
    lqr: values.lqr,
    mpc: values.mpc,
    furthest,
    furthestValue: values[furthest],
  };
}

function binarySearch(
  params: QuadParams,
  spec: { axis: EnvelopeAxis; lo: number; hi: number },
  controller: ControllerId,
  iterations: number,
  horizonS: number,
  dt: number,
): number {
  let lo = spec.lo;
  let hi = spec.hi;
  if (!trialHolds(params, spec.axis, lo, controller, horizonS, dt)) return lo;
  if (trialHolds(params, spec.axis, hi, controller, horizonS, dt)) return hi;
  for (let i = 0; i < iterations; i += 1) {
    const mid = 0.5 * (lo + hi);
    if (trialHolds(params, spec.axis, mid, controller, horizonS, dt)) lo = mid;
    else hi = mid;
  }
  return lo;
}

function trialHolds(
  base: QuadParams,
  axis: EnvelopeAxis,
  value: number,
  controller: ControllerId,
  horizonS: number,
  dt: number,
): boolean {
  const params = { ...base };
  const faults = cloneFaults(DEFAULT_FAULTS);
  let gust = 0;
  if (axis === "payloadKg") params.mass = base.mass + value;
  if (axis === "batterySag") faults.batterySag = value;
  if (axis === "motorLoss") {
    faults.motorSide = "right";
    faults.motorLoss = value;
    faults.motorLag = true;
  }
  if (axis === "gustMs") gust = value;

  const arena = new LockstepArena({
    params,
    controllers: [controller],
    seed: 21,
    dt,
    gains: autoScalePid(params),
  });
  arena.setFaults(faults);
  arena.setTarget(1.2, 3.1);
  const steps = Math.round(horizonS / dt);
  const gustStep = Math.round(0.35 / dt);
  for (let i = 0; i < steps; i += 1) {
    if (gust > 0 && i === gustStep) {
      arena.triggerGust(0.18 * gust * gust, 0);
    }
    arena.step();
  }
  const agent = arena.snapshot().agents[0];
  if (!agent) return false;
  if (agent.crashed || agent.diverged) return false;
  const err = Math.hypot(agent.state.x - 1.2, agent.state.z - 3.1);
  return err < 0.35 && Math.abs(agent.state.theta) < 0.7;
}

function pickFurthest(axes: AxisBreakpoints[]): ControllerId {
  const score: Record<ControllerId, number> = { pid: 0, lqr: 0, mpc: 0 };
  for (const axis of axes) {
    score[axis.furthest] += 1;
  }
  return (["mpc", "lqr", "pid"] as const).reduce((best, id) => (score[id] > score[best] ? id : best), "pid");
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
