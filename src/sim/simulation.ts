import type { ControlOutput } from "../control/cascade";
import { cloneGains, DEFAULT_GAINS, type CascadeGains } from "../control/gains";
import { StepResponseTracker } from "../metrics/stepResponse";
import { cloneState, DEFAULT_HOVER_X, DEFAULT_HOVER_Z, DEFAULT_PARAMS, PHYSICS_DT } from "./params";
import { hoverState, rk4Step } from "./quadrotor";
import type { QuadParams, QuadState, Vec2 } from "./types";
import { WindModel } from "./wind";
import { CascadedPid } from "../control/cascade";

export interface SimSnapshot {
  time: number;
  state: QuadState;
  target: Vec2;
  control: ControlOutput;
  wind: ReturnType<WindModel["snapshot"]>;
}

/**
 * Single-vehicle convenience wrapper used by v1 tests and open-loop plant checks.
 * Waypoint changes keep controller trim; only reset() clears integrators.
 */
export class Simulation {
  readonly params: QuadParams;
  readonly dt: number;
  private readonly controller: CascadedPid;
  private readonly wind: WindModel;
  private readonly metrics: StepResponseTracker;
  private state: QuadState;
  private target: Vec2;
  private time = 0;
  private lastControl: ControlOutput;
  private gains: CascadeGains;

  constructor(params: QuadParams = DEFAULT_PARAMS, dt = PHYSICS_DT) {
    this.params = params;
    this.dt = dt;
    this.gains = cloneGains(DEFAULT_GAINS);
    this.controller = new CascadedPid(params, this.gains);
    this.wind = new WindModel();
    this.metrics = new StepResponseTracker();
    this.state = hoverState(DEFAULT_HOVER_X, DEFAULT_HOVER_Z);
    this.target = { x: DEFAULT_HOVER_X, z: DEFAULT_HOVER_Z };
    const hover = this.params.mass * this.params.gravity;
    this.lastControl = {
      thrusts: { left: hover / 2, right: hover / 2 },
      totalThrust: hover,
      thetaDes: 0,
      thrustDes: hover,
      torque: 0,
    };
    this.metrics.reset(0, this.state.x, this.state.z, this.target.x, this.target.z);
  }

  getState(): QuadState {
    return cloneState(this.state);
  }

  getTarget(): Vec2 {
    return { ...this.target };
  }

  getTime(): number {
    return this.time;
  }

  getGains(): CascadeGains {
    return this.controller.getGains();
  }

  setGains(gains: CascadeGains): void {
    this.gains = cloneGains(gains);
    this.controller.setGains(this.gains);
  }

  setTarget(x: number, z: number): void {
    this.target = { x, z };
    this.controller.setReference(this.target);
    this.metrics.reset(this.time, this.state.x, this.state.z, x, z);
  }

  triggerGust(strength: number, directionRad: number): void {
    this.wind.trigger(strength, directionRad);
  }

  reset(keepTarget = false): void {
    const previousTarget = { ...this.target };
    this.state = hoverState(DEFAULT_HOVER_X, DEFAULT_HOVER_Z);
    this.time = 0;
    this.wind.clear();
    this.controller.reset();
    this.controller.setGains(this.gains);
    this.target = keepTarget ? previousTarget : { x: DEFAULT_HOVER_X, z: DEFAULT_HOVER_Z };
    this.lastControl = this.controller.update(this.state, this.target, this.dt);
    this.metrics.reset(0, this.state.x, this.state.z, this.target.x, this.target.z);
  }

  getController(): CascadedPid {
    return this.controller;
  }

  /** Open-loop physics step used by hover / plant tests. */
  stepOpenLoop(left: number, right: number): void {
    this.wind.step(this.dt);
    this.state = rk4Step(this.state, { left, right }, this.params, this.dt, this.wind.force());
    this.time += this.dt;
    this.lastControl = {
      thrusts: { left, right },
      totalThrust: left + right,
      thetaDes: 0,
      thrustDes: left + right,
      torque: this.params.armLength * (right - left),
    };
    this.metrics.observe(this.time, this.state.x, this.state.z, this.state.theta);
  }

  step(): void {
    this.wind.step(this.dt);
    this.lastControl = this.controller.update(this.state, this.target, this.dt);
    this.state = rk4Step(
      this.state,
      this.lastControl.thrusts,
      this.params,
      this.dt,
      this.wind.force(),
    );
    this.time += this.dt;
    this.metrics.observe(this.time, this.state.x, this.state.z, this.state.theta);
  }

  snapshot(): SimSnapshot {
    return {
      time: this.time,
      state: this.getState(),
      target: this.getTarget(),
      control: {
        ...this.lastControl,
        thrusts: { ...this.lastControl.thrusts },
      },
      wind: this.wind.snapshot(),
    };
  }

  getMetrics(): StepResponseTracker {
    return this.metrics;
  }
}
