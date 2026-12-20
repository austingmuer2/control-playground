import { scaleFlightControllers, stressHorizonScale } from "../advisor/scaleControllers";
import type { ControllerId } from "../control/types";
import { cloneFaults, DEFAULT_FAULTS } from "../sim/faults";
import { LockstepArena } from "../sim/lockstep";
import { PHYSICS_DT } from "../sim/params";
import type { QuadParams } from "../sim/types";
import { hasHoverAero, hoverGustLoads, pointMassGustForceN } from "./hoverAero";

export type EnvelopeAxis = "gustMs" | "payloadKg" | "batterySag" | "motorLoss";

export interface EnvelopeOptions {
  iterations?: number;
  horizonS?: number;
  dt?: number;
}

export interface AxisBreakpoints {
  axis: EnvelopeAxis;
  unit: string;
  pid: number | null;
  lqr: number | null;
  mpc: number | null;
  furthest: ControllerId | null;
  furthestValue: number | null;
  baselinePassed: Record<ControllerId, boolean>;
  status: "ok" | "baseline-fail";
}

export interface EnvelopeReport {
  elapsedMs: number;
  dt: number;
  axes: AxisBreakpoints[];
  furthestController: ControllerId | null;
  notes: string[];
}

export function sweepFailureEnvelope(params: QuadParams, options: EnvelopeOptions = {}): EnvelopeReport {
  const t0 = nowMs();
  const iterations = options.iterations ?? 7;
  const horizonS = (options.horizonS ?? 2.0) * stressHorizonScale(params);
  const dt = options.dt ?? PHYSICS_DT;
  const axes = envelopeAxes(params).map((spec) => sweepAxis(params, spec, iterations, horizonS, dt));
  const furthestController = pickFurthest(axes);
  return {
    elapsedMs: nowMs() - t0,
    dt,
    axes,
    furthestController,
    notes: [
      "Each axis is binary-searched independently on the 240 Hz RK4 planar plant mapped from the CAD mass properties.",
      "A trial fails when the controller crashes, diverges, or misses the waypoint by more than 0.35 m.",
      "If a controller fails at zero fault, baselinePassed is false and the numeric breakpoint is null rather than 0.",
      hasHoverAero(params)
        ? "Winged layouts apply hover-gust drag and pitching/weathercock torque from CAD wing/tail area instead of the point-mass 0.18 V² force."
        : "Unwinged layouts keep the point-mass gust force 0.18 V².",
    ],
  };
}

function envelopeAxes(params: QuadParams): Array<{ axis: EnvelopeAxis; unit: string; lo: number; hi: number }> {
  return [
    { axis: "gustMs", unit: "m/s", lo: 0, hi: 25 },
    { axis: "payloadKg", unit: "kg", lo: 0, hi: Math.max(2.5, 0.5 * params.mass) },
    { axis: "batterySag", unit: "fraction", lo: 0, hi: 0.6 },
    { axis: "motorLoss", unit: "fraction", lo: 0, hi: 0.8 },
  ];
}

function sweepAxis(
  params: QuadParams,
  spec: { axis: EnvelopeAxis; unit: string; lo: number; hi: number },
  iterations: number,
  horizonS: number,
  dt: number,
): AxisBreakpoints {
  const values: Record<ControllerId, number | null> = { pid: spec.lo, lqr: spec.lo, mpc: spec.lo };
  const baselinePassed: Record<ControllerId, boolean> = { pid: true, lqr: true, mpc: true };
  for (const controller of ["pid", "lqr", "mpc"] as const) {
    const result = binarySearch(params, spec, controller, iterations, horizonS, dt);
    values[controller] = result.value;
    baselinePassed[controller] = result.baselinePassed;
  }
  const ranked = (["pid", "lqr", "mpc"] as const).filter((id) => values[id] !== null);
  const furthest = ranked.reduce<ControllerId | null>((best, id) => {
    if (best === null) return id;
    return (values[id] ?? -1) > (values[best] ?? -1) ? id : best;
  }, null);
  const status = (["pid", "lqr", "mpc"] as const).every((id) => baselinePassed[id]) ? "ok" : "baseline-fail";
  return {
    axis: spec.axis,
    unit: spec.unit,
    pid: values.pid,
    lqr: values.lqr,
    mpc: values.mpc,
    furthest,
    furthestValue: furthest ? values[furthest] : null,
    baselinePassed,
    status,
  };
}

function binarySearch(
  params: QuadParams,
  spec: { axis: EnvelopeAxis; lo: number; hi: number },
  controller: ControllerId,
  iterations: number,
  horizonS: number,
  dt: number,
): { value: number | null; baselinePassed: boolean } {
  let lo = spec.lo;
  let hi = spec.hi;
  if (!trialHolds(params, spec.axis, lo, controller, horizonS, dt)) {
    return { value: null, baselinePassed: false };
  }
  if (trialHolds(params, spec.axis, hi, controller, horizonS, dt)) {
    return { value: hi, baselinePassed: true };
  }
  for (let i = 0; i < iterations; i += 1) {
    const mid = 0.5 * (lo + hi);
    if (trialHolds(params, spec.axis, mid, controller, horizonS, dt)) lo = mid;
    else hi = mid;
  }
  return { value: lo, baselinePassed: true };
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
  faults.motorLag = base.motorTau > 1e-4;
  let gust = 0;
  if (axis === "payloadKg") params.mass = base.mass + value;
  if (axis === "batterySag") faults.batterySag = value;
  if (axis === "motorLoss") {
    faults.motorSide = "right";
    faults.motorLoss = value;
    faults.motorLag = true;
  }
  if (axis === "gustMs") gust = value;

  const scaled = scaleFlightControllers(params);
  const arena = new LockstepArena({
    params,
    controllers: [controller],
    seed: 21,
    dt,
    gains: scaled.gains,
    lqr: scaled.lqr,
    mpc: scaled.mpc,
  });
  arena.setFaults(faults);
  arena.setTarget(1.2, 3.1);
  const steps = Math.round(horizonS / dt);
  const gustStep = Math.round(0.35 / dt);
  for (let i = 0; i < steps; i += 1) {
    if (gust > 0 && i === gustStep) {
      if (hasHoverAero(params)) {
        const loads = hoverGustLoads(params, gust);
        arena.triggerGustLoads(loads.fx, loads.fz, loads.torque ?? 0);
      } else {
        arena.triggerGust(pointMassGustForceN(gust), 0);
      }
    }
    arena.step();
  }
  const agent = arena.snapshot().agents[0];
  if (!agent) return false;
  if (agent.crashed || agent.diverged) return false;
  const err = Math.hypot(agent.state.x - 1.2, agent.state.z - 3.1);
  return err < 0.35 && Math.abs(agent.state.theta) < 0.7;
}

function pickFurthest(axes: AxisBreakpoints[]): ControllerId | null {
  const score: Record<ControllerId, number> = { pid: 0, lqr: 0, mpc: 0 };
  for (const axis of axes) {
    if (axis.furthest) score[axis.furthest] += 1;
  }
  const ranked = (["mpc", "lqr", "pid"] as const).reduce((best, id) => (score[id] > score[best] ? id : best), "pid" as ControllerId);
  return score[ranked] > 0 ? ranked : null;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
