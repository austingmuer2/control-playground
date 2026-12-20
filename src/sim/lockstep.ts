import { CascadedPid } from "../control/cascade";
import { cloneGains, DEFAULT_GAINS, type CascadeGains } from "../control/gains";
import { DEFAULT_LQR_WEIGHTS, LqiController, type LqrWeights } from "../control/lqr";
import { DEFAULT_MPC_WEIGHTS, MpcController, type MpcWeights } from "../control/mpc";
import type { ControlOutput, Controller, ControllerId } from "../control/types";
import { CONTROLLER_IDS } from "../control/types";
import { StepResponseTracker, type LiveMetricsSnapshot } from "../metrics/stepResponse";
import { ActuatorModel } from "./actuators";
import { cloneFaults, DEFAULT_FAULTS, type FaultConfig } from "./faults";
import {
  cloneParams,
  cloneState,
  DEFAULT_HOVER_X,
  DEFAULT_HOVER_Z,
  DEFAULT_PARAMS,
  hoverThrustPerRotor,
  PHYSICS_DT,
} from "./params";
import { hoverState, rk4Step } from "./quadrotor";
import { SensorSuite } from "./sensors";
import type { QuadParams, QuadState, Vec2, WindForce } from "./types";
import { WindModel } from "./wind";

export interface AgentTelemetry {
  id: ControllerId;
  name: string;
  state: QuadState;
  estimate: QuadState;
  control: ControlOutput;
  metrics: LiveMetricsSnapshot;
  crashed: boolean;
  diverged: boolean;
  saturationFraction: number;
  headroom: number;
  visible: boolean;
}

export interface ArenaSnapshot {
  time: number;
  target: Vec2;
  wind: ReturnType<WindModel["snapshot"]>;
  params: QuadParams;
  faults: FaultConfig;
  agents: AgentTelemetry[];
}

interface Agent {
  id: ControllerId;
  controller: Controller;
  pid: CascadedPid | null;
  lqr: LqiController | null;
  mpc: MpcController | null;
  state: QuadState;
  estimate: QuadState;
  sensors: SensorSuite;
  actuators: ActuatorModel;
  metrics: StepResponseTracker;
  lastControl: ControlOutput;
  satCount: number;
  stepCount: number;
  crashed: boolean;
  diverged: boolean;
  visible: boolean;
}

export interface ArenaConfig {
  params?: QuadParams;
  controllers?: ControllerId[];
  seed?: number;
  dt?: number;
  gains?: CascadeGains;
  lqr?: LqrWeights;
  mpc?: MpcWeights;
}

const CRASH_Z = 0.08;
const DIVERGE_POS = 18;
const DIVERGE_TILT = (80 * Math.PI) / 180;

export class LockstepArena {
  readonly dt: number;
  private params: QuadParams;
  private faults: FaultConfig;
  private readonly wind: WindModel;
  private target: Vec2;
  private time = 0;
  private seed: number;
  private agents: Agent[] = [];
  private gains: CascadeGains;
  private lqrWeights: LqrWeights;
  private mpcWeights: MpcWeights;
  private enabled: Record<ControllerId, boolean>;

  constructor(config: ArenaConfig = {}) {
    this.dt = config.dt ?? PHYSICS_DT;
    this.params = cloneParams(config.params ?? DEFAULT_PARAMS);
    this.faults = cloneFaults(DEFAULT_FAULTS);
    this.wind = new WindModel();
    this.target = { x: DEFAULT_HOVER_X, z: DEFAULT_HOVER_Z };
    this.seed = config.seed ?? 42;
    this.gains = cloneGains(config.gains ?? DEFAULT_GAINS);
    this.lqrWeights = { ...(config.lqr ?? DEFAULT_LQR_WEIGHTS) };
    this.mpcWeights = { ...(config.mpc ?? DEFAULT_MPC_WEIGHTS) };
    const selected = config.controllers ?? ["pid"];
    this.enabled = { pid: false, lqr: false, mpc: false };
    for (const id of selected) {
      this.enabled[id] = true;
    }
    this.rebuildAgents();
  }

  getParams(): QuadParams {
    return cloneParams(this.params);
  }

  getFaults(): FaultConfig {
    return cloneFaults(this.faults);
  }

  getTarget(): Vec2 {
    return { ...this.target };
  }

  getTime(): number {
    return this.time;
  }

  getEnabled(): Record<ControllerId, boolean> {
    return { ...this.enabled };
  }

  setEnabled(id: ControllerId, on: boolean): void {
    this.enabled[id] = on;
    const agent = this.agents.find((a) => a.id === id);
    if (agent) {
      agent.visible = on;
    } else if (on) {
      this.rebuildAgents(true);
    }
  }

  setVisible(id: ControllerId, visible: boolean): void {
    const agent = this.agents.find((a) => a.id === id);
    if (agent) agent.visible = visible;
  }

  setVehicleParams(params: QuadParams): void {
    this.params = cloneParams(params);
    for (const agent of this.agents) {
      agent.controller.setVehicleParams(this.params);
    }
  }

  setFaults(faults: FaultConfig): void {
    this.faults = cloneFaults(faults);
  }

  setGains(gains: CascadeGains): void {
    this.gains = cloneGains(gains);
    for (const agent of this.agents) {
      agent.pid?.setGains(this.gains);
    }
  }

  getGains(): CascadeGains {
    return cloneGains(this.gains);
  }

  setLqrWeights(weights: LqrWeights): void {
    this.lqrWeights = { ...weights };
    for (const agent of this.agents) {
      agent.lqr?.setWeights(this.lqrWeights);
    }
  }

  getLqrWeights(): LqrWeights {
    return { ...this.lqrWeights };
  }

  setMpcWeights(weights: MpcWeights): void {
    this.mpcWeights = { ...weights };
    for (const agent of this.agents) {
      agent.mpc?.setWeights(this.mpcWeights);
    }
  }

  getMpcWeights(): MpcWeights {
    return { ...this.mpcWeights };
  }

  /** New waypoint: metrics restart, controller trim is preserved. */
  setTarget(x: number, z: number): void {
    this.target = { x, z };
    for (const agent of this.agents) {
      agent.controller.setReference(this.target);
      agent.metrics.reset(this.time, agent.state.x, agent.state.z, x, z);
    }
  }

  triggerGust(strength: number, directionRad: number, torque = 0): void {
    this.wind.trigger(strength, directionRad, undefined, torque);
  }

  triggerGustLoads(fx: number, fz: number, torque = 0): void {
    this.wind.triggerLoads(fx, fz, torque);
  }

  setSteadyWind(fx: number, fz: number): void {
    this.wind.setSteady(fx, fz);
  }

  setTurbulence(sigma: number): void {
    this.wind.setTurbulence(sigma, this.seed);
  }

  setStorm(enabled: boolean): void {
    this.wind.setStorm(enabled, this.seed + 3);
  }

  resetEpisode(): void {
    this.time = 0;
    this.wind.clear();
    this.target = { x: DEFAULT_HOVER_X, z: DEFAULT_HOVER_Z };
    this.rebuildAgents();
  }

  /** Reset flight state and controller memory without rebuilding LQR/MPC designs. */
  restartFlight(): void {
    this.time = 0;
    this.wind.clear();
    this.target = { x: DEFAULT_HOVER_X, z: DEFAULT_HOVER_Z };
    const hover = hoverThrustPerRotor(this.params);
    for (const agent of this.agents) {
      agent.state = hoverState(DEFAULT_HOVER_X, DEFAULT_HOVER_Z);
      agent.estimate = cloneState(agent.state);
      agent.controller.reset(agent.state, this.target);
      agent.sensors.reset(agent.state);
      agent.actuators.reset(hover);
      agent.metrics.reset(0, agent.state.x, agent.state.z, this.target.x, this.target.z);
      agent.lastControl = {
        thrusts: { left: hover, right: hover },
        totalThrust: 2 * hover,
        thetaDes: 0,
        thrustDes: 2 * hover,
        torque: 0,
      };
      agent.satCount = 0;
      agent.stepCount = 0;
      agent.crashed = false;
      agent.diverged = false;
    }
  }

  /** Keep current target/faults/wind configuration but restore hover and clear controllers. */
  resetState(keepTarget = false): void {
    const previous = { ...this.target };
    this.resetEpisode();
    if (keepTarget) {
      this.setTarget(previous.x, previous.z);
    }
  }

  step(): void {
    this.wind.step(this.dt);
    const wind = this.wind.force();
    for (const agent of this.agents) {
      if (!this.enabled[agent.id]) continue;
      this.stepAgent(agent, wind);
    }
    this.time += this.dt;
  }

  snapshot(): ArenaSnapshot {
    return {
      time: this.time,
      target: this.getTarget(),
      wind: this.wind.snapshot(),
      params: this.getParams(),
      faults: this.getFaults(),
      agents: this.agents
        .filter((agent) => this.enabled[agent.id])
        .map((agent) => this.telemetry(agent)),
    };
  }

  getPidIntegrators(): { x: number; z: number; theta: number } | null {
    const pid = this.agents.find((a) => a.pid)?.pid;
    return pid ? pid.getIntegrators() : null;
  }

  primary(): AgentTelemetry | null {
    const snap = this.snapshot();
    return snap.agents[0] ?? null;
  }

  private rebuildAgents(preserve = false): void {
    const previous = preserve ? this.agents : [];
    this.agents = [];
    for (const id of CONTROLLER_IDS) {
      if (!this.enabled[id]) continue;
      const existing = previous.find((a) => a.id === id);
      if (existing) {
        this.agents.push(existing);
        continue;
      }
      this.agents.push(this.makeAgent(id));
    }
  }

  private makeAgent(id: ControllerId): Agent {
    const state = hoverState(DEFAULT_HOVER_X, DEFAULT_HOVER_Z);
    let controller: Controller;
    let pid: CascadedPid | null = null;
    let lqr: LqiController | null = null;
    let mpc: MpcController | null = null;
    if (id === "pid") {
      pid = new CascadedPid(this.params, this.gains);
      controller = pid;
    } else if (id === "lqr") {
      lqr = new LqiController(this.params, this.dt, this.lqrWeights);
      controller = lqr;
    } else {
      mpc = new MpcController(this.params, this.mpcWeights);
      controller = mpc;
    }
    const hover = hoverThrustPerRotor(this.params);
    const actuators = new ActuatorModel();
    actuators.reset(hover);
    const sensors = new SensorSuite(this.seed + id.charCodeAt(0), state);
    const metrics = new StepResponseTracker();
    metrics.reset(0, state.x, state.z, this.target.x, this.target.z);
    const lastControl: ControlOutput = {
      thrusts: { left: hover, right: hover },
      totalThrust: 2 * hover,
      thetaDes: 0,
      thrustDes: 2 * hover,
      torque: 0,
    };
    return {
      id,
      controller,
      pid,
      lqr,
      mpc,
      state,
      estimate: cloneState(state),
      sensors,
      actuators,
      metrics,
      lastControl,
      satCount: 0,
      stepCount: 0,
      crashed: false,
      diverged: false,
      visible: true,
    };
  }

  private stepAgent(agent: Agent, wind: WindForce): void {
    if (agent.crashed || agent.diverged) {
      agent.metrics.observe(this.time, agent.state.x, agent.state.z, agent.state.theta);
      return;
    }
    agent.estimate = agent.sensors.observe(
      this.time,
      agent.state,
      this.faults,
      this.dt,
      this.params,
      agent.lastControl.thrusts,
    );
    agent.lastControl = agent.controller.update(agent.estimate, this.target, this.dt);
    const actual = agent.actuators.step(agent.lastControl.thrusts, this.params, this.faults, this.dt);
    agent.state = rk4Step(agent.state, actual, this.params, this.dt, wind);
    agent.stepCount += 1;
    const ceiling = this.params.maxThrustPerRotor;
    const headL = 1 - agent.lastControl.thrusts.left / Math.max(1e-6, ceiling);
    const headR = 1 - agent.lastControl.thrusts.right / Math.max(1e-6, ceiling);
    const headroom = Math.max(0, Math.min(headL, headR));
    if (agent.lastControl.saturated || headroom < 0.02) {
      agent.satCount += 1;
    }
    if (agent.state.z <= CRASH_Z) {
      agent.crashed = true;
      agent.state.z = 0;
      agent.state.vz = 0;
    }
    if (
      !Number.isFinite(agent.state.x) ||
      Math.abs(agent.state.x) > DIVERGE_POS ||
      Math.abs(agent.state.z) > DIVERGE_POS ||
      Math.abs(agent.state.theta) > DIVERGE_TILT
    ) {
      agent.diverged = true;
    }
    agent.metrics.observe(this.time + this.dt, agent.state.x, agent.state.z, agent.state.theta);
  }

  private telemetry(agent: Agent): AgentTelemetry {
    const ceiling = this.params.maxThrustPerRotor;
    const headL = 1 - agent.lastControl.thrusts.left / Math.max(1e-6, ceiling);
    const headR = 1 - agent.lastControl.thrusts.right / Math.max(1e-6, ceiling);
    return {
      id: agent.id,
      name: agent.controller.name,
      state: cloneState(agent.state),
      estimate: cloneState(agent.estimate),
      control: {
        ...agent.lastControl,
        thrusts: { ...agent.lastControl.thrusts },
      },
      metrics: agent.metrics.snapshot(),
      crashed: agent.crashed,
      diverged: agent.diverged,
      saturationFraction: agent.stepCount > 0 ? agent.satCount / agent.stepCount : 0,
      headroom: Math.max(0, Math.min(headL, headR)),
      visible: agent.visible,
    };
  }
}
