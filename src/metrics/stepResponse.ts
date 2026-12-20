export interface Sample {
  t: number;
  y: number;
}

export interface StepMetrics {
  overshootPct: number | null;
  settlingTime: number | null;
  steadyStateError: number | null;
  riseTime: number | null;
  peakTiltDeg: number | null;
  settled: boolean;
}

export interface AxisLiveMetrics {
  overshootPct: number;
  settlingTime: number | null;
  steadyStateError: number;
  riseTime: number | null;
  settled: boolean;
}

export interface LiveMetricsSnapshot extends StepMetrics {
  elapsed: number;
  currentError: number;
  projectionProgress: number;
  x: AxisLiveMetrics;
  z: AxisLiveMetrics;
}

const DEFAULT_BAND = 0.02;

function stepSize(y0: number, yf: number): number {
  return yf - y0;
}

function absStep(y0: number, yf: number): number {
  return Math.abs(stepSize(y0, yf));
}

function normalizeProgress(y: number, y0: number, yf: number): number {
  const delta = stepSize(y0, yf);
  if (Math.abs(delta) < 1e-12) {
    return 1;
  }
  return (y - y0) / delta;
}

/**
 * Batch step-response metrics for a 1-D signal.
 * Overshoot is the peak excursion past the setpoint, as a percent of |yf − y0|.
 * Rise time is 10% → 90%. Settling uses a ±2% band of the step size by default.
 */
export function computeStepResponseMetrics(
  samples: readonly Sample[],
  y0: number,
  yf: number,
  band = DEFAULT_BAND,
): StepMetrics {
  if (samples.length === 0) {
    return {
      overshootPct: null,
      settlingTime: null,
      steadyStateError: null,
      riseTime: null,
      peakTiltDeg: null,
      settled: false,
    };
  }

  const delta = absStep(y0, yf);
  const last = samples[samples.length - 1];
  if (!last) {
    return {
      overshootPct: null,
      settlingTime: null,
      steadyStateError: null,
      riseTime: null,
      peakTiltDeg: null,
      settled: false,
    };
  }

  let peakProgress = Number.NEGATIVE_INFINITY;
  let t10: number | null = null;
  let t90: number | null = null;
  let lastOutside = samples[0]?.t ?? 0;
  let everInside = false;

  for (const sample of samples) {
    const progress = normalizeProgress(sample.y, y0, yf);
    if (progress > peakProgress) {
      peakProgress = progress;
    }
    if (t10 === null && progress >= 0.1) {
      t10 = sample.t;
    }
    if (t90 === null && progress >= 0.9) {
      t90 = sample.t;
    }
    const err = Math.abs(sample.y - yf);
    const tol = delta < 1e-12 ? band : band * delta;
    if (err > tol) {
      lastOutside = sample.t;
      everInside = false;
    } else {
      everInside = true;
    }
  }

  const overshootPct = delta < 1e-12 ? 0 : Math.max(0, (peakProgress - 1) * 100);
  const riseTime = t10 !== null && t90 !== null ? t90 - t10 : null;
  const finalErr = Math.abs(last.y - yf);
  const tol = delta < 1e-12 ? band : band * delta;
  const settled = everInside && finalErr <= tol && last.t > lastOutside - 1e-12;
  const settlingTime = settled ? lastOutside : null;

  return {
    overshootPct,
    settlingTime,
    steadyStateError: finalErr,
    riseTime,
    peakTiltDeg: null,
    settled,
  };
}

class AxisTracker {
  private y0 = 0;
  private yf = 0;
  private peakProgress = 0;
  private t10: number | null = null;
  private t90: number | null = null;
  private lastOutside = 0;
  private lastY = 0;
  private lastT = 0;
  private readonly band: number;

  constructor(band: number) {
    this.band = band;
  }

  reset(y0: number, yf: number): void {
    this.y0 = y0;
    this.yf = yf;
    this.peakProgress = 0;
    this.t10 = null;
    this.t90 = null;
    this.lastOutside = 0;
    this.lastY = y0;
    this.lastT = 0;
    this.observe(0, y0);
  }

  observe(t: number, y: number): void {
    const progress = normalizeProgress(y, this.y0, this.yf);
    if (progress > this.peakProgress) {
      this.peakProgress = progress;
    }
    if (this.t10 === null && progress >= 0.1) {
      this.t10 = t;
    }
    if (this.t90 === null && progress >= 0.9) {
      this.t90 = t;
    }
    const delta = absStep(this.y0, this.yf);
    const err = Math.abs(y - this.yf);
    const tol = delta < 1e-12 ? this.band : this.band * delta;
    if (err > tol) {
      this.lastOutside = t;
    }
    this.lastY = y;
    this.lastT = t;
  }

  snapshot(): AxisLiveMetrics {
    const delta = absStep(this.y0, this.yf);
    const overshootPct = delta < 1e-12 ? 0 : Math.max(0, (this.peakProgress - 1) * 100);
    const riseTime = this.t10 !== null && this.t90 !== null ? this.t90 - this.t10 : null;
    const sse = Math.abs(this.lastY - this.yf);
    const tol = delta < 1e-12 ? this.band : this.band * delta;
    const settled = sse <= tol && this.lastT >= this.lastOutside - 1e-12;
    return {
      overshootPct,
      settlingTime: settled ? this.lastOutside : null,
      steadyStateError: sse,
      riseTime,
      settled,
    };
  }
}

/**
 * Live tracker for a 2-D waypoint step.
 *
 * Aggregate progress is the signed projection of (p − p0) onto the start→target
 * vector, so travelling past the target produces progress > 1 and a nonzero
 * overshoot. Per-axis X/Z trackers report independent overshoot, rise, settle,
 * and steady-state error.
 */
export class StepResponseTracker {
  private startX = 0;
  private startZ = 0;
  private targetX = 0;
  private targetZ = 0;
  private t0 = 0;
  private peakProgress = 0;
  private t10: number | null = null;
  private t90: number | null = null;
  private lastOutside = 0;
  private peakTiltRad = 0;
  private lastError = 0;
  private lastProgress = 0;
  private lastT = 0;
  private active = false;
  private readonly band: number;
  private readonly axisX: AxisTracker;
  private readonly axisZ: AxisTracker;

  constructor(band = DEFAULT_BAND) {
    this.band = band;
    this.axisX = new AxisTracker(band);
    this.axisZ = new AxisTracker(band);
  }

  reset(time: number, x: number, z: number, targetX: number, targetZ: number): void {
    this.startX = x;
    this.startZ = z;
    this.targetX = targetX;
    this.targetZ = targetZ;
    this.t0 = time;
    this.peakProgress = 0;
    this.t10 = null;
    this.t90 = null;
    this.lastOutside = 0;
    this.peakTiltRad = 0;
    this.lastError = Math.hypot(targetX - x, targetZ - z);
    this.lastProgress = 0;
    this.lastT = 0;
    this.active = true;
    this.axisX.reset(x, targetX);
    this.axisZ.reset(z, targetZ);
    this.observe(time, x, z, 0);
  }

  observe(time: number, x: number, z: number, theta: number): void {
    if (!this.active) {
      return;
    }
    const t = Math.max(0, time - this.t0);
    const dx = this.targetX - this.startX;
    const dz = this.targetZ - this.startZ;
    const len2 = dx * dx + dz * dz;
    const progress = len2 < 1e-12 ? 1 : ((x - this.startX) * dx + (z - this.startZ) * dz) / len2;

    if (progress > this.peakProgress) {
      this.peakProgress = progress;
    }
    if (this.t10 === null && progress >= 0.1) {
      this.t10 = t;
    }
    if (this.t90 === null && progress >= 0.9) {
      this.t90 = t;
    }

    const remaining = Math.hypot(this.targetX - x, this.targetZ - z);
    const initial = Math.hypot(dx, dz);
    const tol = initial < 1e-12 ? this.band : this.band * initial;
    if (remaining > tol) {
      this.lastOutside = t;
    }

    const tilt = Math.abs(theta);
    if (tilt > this.peakTiltRad) {
      this.peakTiltRad = tilt;
    }

    this.axisX.observe(t, x);
    this.axisZ.observe(t, z);
    this.lastError = remaining;
    this.lastProgress = progress;
    this.lastT = t;
  }

  snapshot(): LiveMetricsSnapshot {
    const emptyAxis: AxisLiveMetrics = {
      overshootPct: 0,
      settlingTime: null,
      steadyStateError: 0,
      riseTime: null,
      settled: false,
    };
    if (!this.active) {
      return {
        overshootPct: null,
        settlingTime: null,
        steadyStateError: null,
        riseTime: null,
        peakTiltDeg: null,
        settled: false,
        elapsed: 0,
        currentError: 0,
        projectionProgress: 0,
        x: emptyAxis,
        z: emptyAxis,
      };
    }

    const overshootPct = Math.max(0, (this.peakProgress - 1) * 100);
    const riseTime = this.t10 !== null && this.t90 !== null ? this.t90 - this.t10 : null;
    const initial = Math.max(1e-9, Math.hypot(this.targetX - this.startX, this.targetZ - this.startZ));
    const inBand = this.lastError <= this.band * initial;
    const settled = inBand && this.lastT >= this.lastOutside;
    const settlingTime = settled ? this.lastOutside : null;
    const x = this.axisX.snapshot();
    const z = this.axisZ.snapshot();

    return {
      overshootPct,
      settlingTime,
      steadyStateError: this.lastError,
      riseTime,
      peakTiltDeg: (this.peakTiltRad * 180) / Math.PI,
      settled,
      elapsed: this.lastT,
      currentError: this.lastError,
      projectionProgress: this.lastProgress,
      x,
      z,
    };
  }
}
