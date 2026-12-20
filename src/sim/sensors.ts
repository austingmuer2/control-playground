import { Mulberry32 } from "../math/prng";
import { cloneState } from "./params";
import type { FaultConfig } from "./faults";
import type { QuadState } from "./types";

interface Buffered {
  t: number;
  state: QuadState;
}

/**
 * Measurement chain: transport lag, IMU noise, GPS dropout, optional α-β filter.
 * Controllers consume the estimate, never the true plant state, when faults are on.
 */
export class SensorSuite {
  private readonly rng: Mulberry32;
  private buffer: Buffered[] = [];
  private lastGps: { x: number; z: number; vx: number; vz: number } | null = null;
  private dropoutUntil = -1;
  private estimate: QuadState;
  private readonly seed: number;

  constructor(seed: number, initial: QuadState) {
    this.seed = seed;
    this.rng = new Mulberry32(seed);
    this.estimate = cloneState(initial);
    this.lastGps = { x: initial.x, z: initial.z, vx: initial.vx, vz: initial.vz };
  }

  reset(initial: QuadState): void {
    this.rng.reset(this.seed);
    this.buffer = [];
    this.lastGps = { x: initial.x, z: initial.z, vx: initial.vx, vz: initial.vz };
    this.dropoutUntil = -1;
    this.estimate = cloneState(initial);
  }

  observe(time: number, truth: QuadState, faults: FaultConfig, dt: number): QuadState {
    this.buffer.push({ t: time, state: cloneState(truth) });
    const lag = Math.max(0, faults.sensorLagMs) / 1000;
    while (this.buffer.length > 2 && time - this.buffer[0]!.t > lag + 0.25) {
      this.buffer.shift();
    }

    const delayed = this.sampleDelayed(time - lag);
    const noisy: QuadState = {
      x: delayed.x,
      z: delayed.z,
      theta: delayed.theta + faults.imuNoise * 0.35 * this.rng.gaussian(),
      vx: delayed.vx,
      vz: delayed.vz,
      omega: delayed.omega + faults.imuNoise * this.rng.gaussian(),
    };

    if (faults.gpsDropout) {
      if (this.dropoutUntil < 0) {
        this.dropoutUntil = time + Math.max(0.05, faults.gpsDropoutSeconds);
      }
      if (time <= this.dropoutUntil && this.lastGps) {
        noisy.x = this.lastGps.x;
        noisy.z = this.lastGps.z;
        noisy.vx = this.lastGps.vx;
        noisy.vz = this.lastGps.vz;
      } else if (time > this.dropoutUntil) {
        this.lastGps = { x: delayed.x, z: delayed.z, vx: delayed.vx, vz: delayed.vz };
      }
    } else {
      this.dropoutUntil = -1;
      this.lastGps = { x: delayed.x, z: delayed.z, vx: delayed.vx, vz: delayed.vz };
    }

    if (!faults.useEstimator) {
      this.estimate = noisy;
      return cloneState(this.estimate);
    }

    this.estimate = alphaBeta(this.estimate, noisy, dt, faults.gpsDropout && time <= this.dropoutUntil);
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

function alphaBeta(prev: QuadState, meas: QuadState, dt: number, deadReckon: boolean): QuadState {
  const safeDt = Math.max(dt, 1e-6);
  if (deadReckon) {
    return {
      x: prev.x + prev.vx * safeDt,
      z: prev.z + prev.vz * safeDt,
      theta: 0.85 * (prev.theta + meas.omega * safeDt) + 0.15 * meas.theta,
      vx: prev.vx,
      vz: prev.vz,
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
