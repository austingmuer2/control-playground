import { clamp } from "../sim/params";

export interface PidGains {
  kp: number;
  ki: number;
  kd: number;
}

export interface PidConfig {
  gains: PidGains;
  outputMin: number;
  outputMax: number;
  integratorMin: number;
  integratorMax: number;
  /** First-order derivative low-pass time constant (seconds). */
  derivativeTau: number;
  /** Back-calculation tracking gain. Set 0 to use integrator clamping only. */
  backCalcGain: number;
}

/**
 * Discrete PID with:
 * - derivative on measurement (avoids setpoint kick on new waypoints)
 * - low-pass filtered derivative
 * - integrator clamping
 * - back-calculation anti-windup against output saturation
 */
export class PidController {
  private readonly config: PidConfig;
  private integrator = 0;
  private prevMeasurement = 0;
  private derivFiltered = 0;
  private initialized = false;
  private lastOutput = 0;

  constructor(config: PidConfig) {
    this.config = {
      ...config,
      gains: { ...config.gains },
    };
  }

  setGains(gains: PidGains): void {
    this.config.gains.kp = gains.kp;
    this.config.gains.ki = gains.ki;
    this.config.gains.kd = gains.kd;
  }

  setLimits(outputMin: number, outputMax: number, integratorMin: number, integratorMax: number): void {
    this.config.outputMin = outputMin;
    this.config.outputMax = outputMax;
    this.config.integratorMin = integratorMin;
    this.config.integratorMax = integratorMax;
    this.integrator = clamp(this.integrator, integratorMin, integratorMax);
  }

  getGains(): PidGains {
    return { ...this.config.gains };
  }

  reset(): void {
    this.integrator = 0;
    this.prevMeasurement = 0;
    this.derivFiltered = 0;
    this.initialized = false;
    this.lastOutput = 0;
  }

  getIntegrator(): number {
    return this.integrator;
  }

  getLastOutput(): number {
    return this.lastOutput;
  }

  update(setpoint: number, measurement: number, dt: number): number {
    const { kp, ki, kd } = this.config.gains;
    const safeDt = dt > 0 ? dt : 1e-6;
    const error = setpoint - measurement;

    const p = kp * error;

    this.integrator += error * safeDt;
    this.integrator = clamp(this.integrator, this.config.integratorMin, this.config.integratorMax);

    let derivative = 0;
    if (this.initialized) {
      // Derivative on measurement: d(error)/dt = -d(measurement)/dt for a held setpoint.
      const raw = -(measurement - this.prevMeasurement) / safeDt;
      const tau = Math.max(0, this.config.derivativeTau);
      const alpha = tau / (tau + safeDt);
      this.derivFiltered = alpha * this.derivFiltered + (1 - alpha) * raw;
      derivative = this.derivFiltered;
    } else {
      this.initialized = true;
      this.derivFiltered = 0;
    }
    this.prevMeasurement = measurement;

    const unsaturated = p + ki * this.integrator + kd * derivative;
    const saturated = clamp(unsaturated, this.config.outputMin, this.config.outputMax);

    if (this.config.backCalcGain > 0 && ki !== 0) {
      this.integrator += safeDt * this.config.backCalcGain * (saturated - unsaturated);
      this.integrator = clamp(this.integrator, this.config.integratorMin, this.config.integratorMax);
    }

    this.lastOutput = saturated;
    return saturated;
  }
}
