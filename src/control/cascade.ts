import { clamp, cloneParams, DEFAULT_PARAMS, hoverThrustTotal } from "../sim/params";
import type { QuadParams, QuadState, Vec2 } from "../sim/types";
import { allocateAttitudePriority } from "./allocation";
import { cloneGains, DEFAULT_GAINS, type CascadeGains } from "./gains";
import { PidController, type PidGains } from "./pid";
import type { ControlOutput, Controller, ControllerDiagnostics } from "./types";

export type { ControlOutput };

/**
 * Cascaded PID:
 *   outer x  → desired tilt (clamped)
 *   outer z  → collective thrust with gravity feedforward and tilt compensation
 *   inner θ  → differential rotor torque
 * Allocation preserves attitude authority when a rotor saturates.
 */
export class CascadedPid implements Controller {
  readonly id = "pid" as const;
  readonly name = "Cascaded PID";
  private params: QuadParams;
  private readonly pidX: PidController;
  private readonly pidZ: PidController;
  private readonly pidTheta: PidController;
  private gains: CascadeGains;
  private lastSaturated = false;

  constructor(params: QuadParams = DEFAULT_PARAMS, gains: CascadeGains = DEFAULT_GAINS) {
    this.params = cloneParams(params);
    this.gains = cloneGains(gains);

    const maxTilt = params.maxTilt;
    this.pidX = new PidController({
      gains: this.gains.x,
      outputMin: -maxTilt,
      outputMax: maxTilt,
      integratorMin: -maxTilt,
      integratorMax: maxTilt,
      derivativeTau: 0.04,
      backCalcGain: 8,
    });

    const hover = hoverThrustTotal(params);
    const maxTotal = 2 * params.maxThrustPerRotor;
    this.pidZ = new PidController({
      gains: this.gains.z,
      outputMin: -hover,
      outputMax: maxTotal - hover,
      integratorMin: -hover,
      integratorMax: maxTotal,
      derivativeTau: 0.05,
      backCalcGain: 6,
    });

    const maxTorque = params.armLength * params.maxThrustPerRotor;
    this.pidTheta = new PidController({
      gains: this.gains.theta,
      outputMin: -maxTorque,
      outputMax: maxTorque,
      integratorMin: -maxTorque,
      integratorMax: maxTorque,
      derivativeTau: 0.02,
      backCalcGain: 12,
    });
  }

  setGains(gains: CascadeGains): void {
    this.gains = cloneGains(gains);
    this.pidX.setGains(this.gains.x);
    this.pidZ.setGains(this.gains.z);
    this.pidTheta.setGains(this.gains.theta);
  }

  setLoopGains(loop: keyof CascadeGains, gains: PidGains): void {
    this.gains[loop] = { ...gains };
    if (loop === "x") this.pidX.setGains(gains);
    if (loop === "z") this.pidZ.setGains(gains);
    if (loop === "theta") this.pidTheta.setGains(gains);
  }

  getGains(): CascadeGains {
    return cloneGains(this.gains);
  }

  setVehicleParams(params: QuadParams): void {
    this.params = cloneParams(params);
    this.pidX.setLimits(-params.maxTilt, params.maxTilt, -params.maxTilt, params.maxTilt);
    const hover = hoverThrustTotal(params);
    const maxTotal = 2 * params.maxThrustPerRotor;
    this.pidZ.setLimits(-hover, maxTotal - hover, -hover, maxTotal);
    const maxTorque = params.armLength * params.maxThrustPerRotor;
    this.pidTheta.setLimits(-maxTorque, maxTorque, -maxTorque, maxTorque);
  }

  reset(_state?: QuadState, _ref?: Vec2): void {
    this.pidX.reset();
    this.pidZ.reset();
    this.pidTheta.reset();
    this.lastSaturated = false;
  }

  setReference(_ref: Vec2): void {
    // Keep integrator / derivative history so wind trim survives waypoint clicks.
  }

  getIntegrators(): { x: number; z: number; theta: number } {
    return {
      x: this.pidX.getIntegrator(),
      z: this.pidZ.getIntegrator(),
      theta: this.pidTheta.getIntegrator(),
    };
  }

  diagnostics(): ControllerDiagnostics {
    return { solveMs: 0, saturated: this.lastSaturated };
  }

  update(state: QuadState, target: Vec2, dt: number): ControlOutput {
    const thetaDes = -this.pidX.update(target.x, state.x, dt);

    const extraThrust = this.pidZ.update(target.z, state.z, dt);
    const cosTilt = Math.max(0.5, Math.cos(state.theta));
    const thrustDes = clamp(
      hoverThrustTotal(this.params) / cosTilt + extraThrust,
      0,
      2 * this.params.maxThrustPerRotor,
    );

    const torque = this.pidTheta.update(thetaDes, state.theta, dt);
    const allocated = allocateAttitudePriority(thrustDes, torque, this.params);
    this.lastSaturated = allocated.saturated;

    return {
      thrusts: allocated.thrusts,
      totalThrust: allocated.thrusts.left + allocated.thrusts.right,
      thetaDes,
      thrustDes,
      torque,
      saturated: allocated.saturated,
      solveMs: 0,
    };
  }
}
