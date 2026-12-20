import { Mulberry32 } from "../math/prng";
import { cloneState } from "./params";
import { rk4Step } from "./quadrotor";
import type { FaultConfig } from "./faults";
import type { QuadParams, QuadState, RotorThrusts } from "./types";

interface Buffered {
  t: number;
  state: QuadState;
}

interface ThrustSample {
  t: number;
  thrusts: RotorThrusts;
}

/**
 * Measurement chain: transport lag, IMU noise, GPS dropout, optional α-β filter.
 * Controllers consume the estimate, never the true plant state, when faults are on.
 */
export class SensorSuite {
  private readonly rng: Mulberry32;
  private buffer: Buffered[] = [];
  private thrustHist: ThrustSample[] = [];
  private dropoutUntil = -1;
  private estimate: QuadState;
  private deadReckon: QuadState;
  private readonly seed: number;

  constructor(seed: number, initial: QuadState) {
    this.seed = seed;
    this.rng = new Mulberry32(seed);
    this.estimate = cloneState(initial);
    this.deadReckon = cloneState(initial);
  }

  reset(initial: QuadState): void {
    this.rng.reset(this.seed);
    this.buffer = [];
    this.thrustHist = [];
    this.dropoutUntil = -1;
    this.estimate = cloneState(initial);
    this.deadReckon = cloneState(initial);
  }

  observe(
    time: number,
    truth: QuadState,
    faults: FaultConfig,
    dt: number,
    params?: QuadParams,
    thrusts?: RotorThrusts,
  ): QuadState {
    this.buffer.push({ t: time, state: cloneState(truth) });
    if (thrusts) {
      this.thrustHist.push({ t: time, thrusts: { ...thrusts } });
    }
    const lag = Math.max(0, faults.sensorLagMs) / 1000;
    while (this.buffer.length > 2 && time - this.buffer[0]!.t > lag + 0.25) {
      this.buffer.shift();
    }
    while (this.thrustHist.length > 2 && time - this.thrustHist[0]!.t > lag + 0.25) {
      this.thrustHist.shift();
    }

    const delayed = this.sampleDelayed(time - lag);
    const noisy: QuadState = {
      x: delayed.x,
      z: delayed.z,
      theta: delayed.theta + faults.imuNoise * 0.2 * this.rng.gaussian(),
      vx: delayed.vx,
      vz: delayed.vz,
      omega: delayed.omega + faults.imuNoise * 0.6 * this.rng.gaussian(),
    };

    if (faults.gpsDropout && this.dropoutUntil < 0) {
      this.dropoutUntil = time + Math.max(0.05, faults.gpsDropoutSeconds);
      this.deadReckon = cloneState(this.estimate);
    }
    const dropoutActive = faults.gpsDropout && time <= this.dropoutUntil;

    const predicted =
      lag > 1e-6 && params ? replay(noisy, this.thrustHist, time - lag, time, params, dt) : noisy;

    if (dropoutActive) {
      if (params && thrusts) {
        this.deadReckon = rk4Step(this.deadReckon, thrusts, params, dt);
      } else {
        this.deadReckon = {
          ...this.deadReckon,
          x: this.deadReckon.x + this.deadReckon.vx * dt,
          z: this.deadReckon.z + this.deadReckon.vz * dt,
        };
      }
      predicted.x = this.deadReckon.x;
      predicted.z = this.deadReckon.z;
      predicted.vx = this.deadReckon.vx;
      predicted.vz = this.deadReckon.vz;
    } else {
      this.dropoutUntil = faults.gpsDropout ? this.dropoutUntil : -1;
      this.deadReckon = cloneState(predicted);
    }

    if (!faults.useEstimator) {
      this.estimate = predicted;
      return cloneState(this.estimate);
    }

    this.estimate = alphaBeta(this.estimate, predicted, dt, dropoutActive);
    return cloneState(this.estimate);
  }

  private sampleDelayed(targetTime: number): QuadState {
    if (this.buffer.length === 0) {
      return cloneState(this.estimate);
    }
    let chosen = this.buffer[0]!;
    for (const sample of this.buffer) {
      if (sample.t <= targetTime) {
        chosen = sample;
      } else {
        break;
      }
    }
    return cloneState(chosen.state);
  }
}

function replay(
  state: QuadState,
  history: ThrustSample[],
  t0: number,
  t1: number,
  params: QuadParams,
  dt: number,
): QuadState {
  let next = cloneState(state);
  let t = t0;
  const fallback = history[history.length - 1]?.thrusts ?? { left: 0, right: 0 };
  while (t < t1 - 1e-12) {
    const h = Math.min(dt, t1 - t);
    let thrusts = fallback;
    for (const sample of history) {
      if (sample.t <= t + 1e-12) {
        thrusts = sample.thrusts;
      } else {
        break;
      }
    }
    next = rk4Step(next, thrusts, params, h);
    t += h;
  }
  return next;
}

function alphaBeta(prev: QuadState, meas: QuadState, dt: number, deadReckon: boolean): QuadState {
  const safeDt = Math.max(dt, 1e-6);
  if (deadReckon) {
    return {
      x: meas.x,
      z: meas.z,
      theta: 0.78 * (prev.theta + meas.omega * safeDt) + 0.22 * meas.theta,
      vx: meas.vx,
      vz: meas.vz,
      omega: meas.omega,
    };
  }
  const alpha = 0.45;
  const beta = 0.08;
  const xPred = prev.x + prev.vx * safeDt;
  const zPred = prev.z + prev.vz * safeDt;
  const rx = meas.x - xPred;
  const rz = meas.z - zPred;
  return {
    x: xPred + alpha * rx,
    z: zPred + alpha * rz,
    vx: prev.vx + (beta / safeDt) * rx,
    vz: prev.vz + (beta / safeDt) * rz,
    theta: 0.82 * (prev.theta + meas.omega * safeDt) + 0.18 * meas.theta,
    omega: meas.omega,
  };
}
