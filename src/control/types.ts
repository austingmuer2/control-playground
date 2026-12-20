import type { QuadParams, QuadState, RotorThrusts, Vec2 } from "../sim/types";

export interface ControlOutput {
  thrusts: RotorThrusts;
  totalThrust: number;
  thetaDes: number;
  thrustDes: number;
  torque: number;
  saturated?: boolean;
  solveMs?: number;
}

export interface ControllerDiagnostics {
  solveMs: number;
  saturated: boolean;
  cost?: number;
}

export interface Controller {
  readonly id: ControllerId;
  readonly name: string;
  reset(state: QuadState, ref: Vec2): void;
  /** New waypoint: keep integrator / trim / warm-start. */
  setReference(ref: Vec2): void;
  update(measurement: QuadState, reference: Vec2, dt: number): ControlOutput;
  setVehicleParams(params: QuadParams): void;
  diagnostics(): ControllerDiagnostics;
}

export type ControllerId = "pid" | "lqr" | "mpc";

export const CONTROLLER_IDS: ControllerId[] = ["pid", "lqr", "mpc"];

export const CONTROLLER_LABELS: Record<ControllerId, string> = {
  pid: "Cascaded PID",
  lqr: "LQR / LQI",
  mpc: "Constrained MPC",
};

export const CONTROLLER_COLORS: Record<ControllerId, string> = {
  pid: "#4fd2c2",
  lqr: "#7eb6ff",
  mpc: "#e7a0ff",
};
