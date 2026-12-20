import { clamp, DEFAULT_PARAMS, hoverThrustTotal } from "../sim/params";
import type { QuadParams, QuadState, RotorThrusts, Vec2 } from "../sim/types";
import { cloneGains, DEFAULT_GAINS, type CascadeGains } from "./gains";
import { PidController, type PidGains } from "./pid";

export interface ControlOutput {
  thrusts: RotorThrusts;
  totalThrust: number;
  thetaDes: number;
  thrustDes: number;
  torque: number;
}

/**
 * Cascaded PID:
 *   outer x  → desired tilt (clamped)
 *   outer z  → collective thrust with gravity feedforward and tilt compensation
 *   inner θ  → differential rotor torque
 */
export class CascadedPid {
  private readonly params: QuadParams;
  private readonly pidX: PidController;
  private readonly pidZ: PidController;
  private readonly pidTheta: PidController;
  private gains: CascadeGains;

  constructor(params: QuadParams = DEFAULT_PARAMS, gains: CascadeGains = DEFAULT_GAINS) {
    this.params = params;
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

  reset(): void {
    this.pidX.reset();
    this.pidZ.reset();
    this.pidTheta.reset();
  }

  update(state: QuadState, target: Vec2, dt: number): ControlOutput {
    // Positive tilt produces −x acceleration, so the x-loop command is negated.
    const thetaDes = -this.pidX.update(target.x, state.x, dt);

    const extraThrust = this.pidZ.update(target.z, state.z, dt);
    const cosTilt = Math.max(0.5, Math.cos(state.theta));
    const thrustDes = clamp(
      hoverThrustTotal(this.params) / cosTilt + extraThrust,
      0,
      2 * this.params.maxThrustPerRotor,
    );

    const torque = this.pidTheta.update(thetaDes, state.theta, dt);

    const half = thrustDes / 2;
    const diff = torque / (2 * this.params.armLength);
    let left = clamp(half - diff, this.params.minThrustPerRotor, this.params.maxThrustPerRotor);
    let right = clamp(half + diff, this.params.minThrustPerRotor, this.params.maxThrustPerRotor);

    // Re-center collective if one rotor saturates so attitude priority is preserved
    // without exceeding per-rotor limits.
    const allocated = left + right;
    if (allocated > 0 && Math.abs(allocated - thrustDes) > 1e-9) {
      const scale = thrustDes / allocated;
      left = clamp(left * scale, this.params.minThrustPerRotor, this.params.maxThrustPerRotor);
      right = clamp(right * scale, this.params.minThrustPerRotor, this.params.maxThrustPerRotor);
    }

    return {
      thrusts: { left, right },
      totalThrust: left + right,
      thetaDes,
      thrustDes,
      torque,
    };
  }
}
