import { describe, expect, it } from "vitest";
import { computeStepResponseMetrics, type Sample } from "../src/metrics/stepResponse";

function sampleSignal(fn: (t: number) => number, tEnd: number, dt: number): Sample[] {
  const samples: Sample[] = [];
  for (let t = 0; t <= tEnd + 1e-12; t += dt) {
    samples.push({ t, y: fn(t) });
  }
  return samples;
}

describe("step-response metrics", () => {
  it("matches analytic first-order rise, settling, overshoot, and SSE", () => {
    const tau = 0.4;
    const y0 = 0;
    const yf = 1;
    const samples = sampleSignal((t) => 1 - Math.exp(-t / tau), 4, 0.001);
    const metrics = computeStepResponseMetrics(samples, y0, yf);

    const riseAnalytic = tau * Math.log(9);
    const settleAnalytic = -tau * Math.log(0.02);

    expect(metrics.overshootPct).toBeCloseTo(0, 6);
    expect(metrics.riseTime).not.toBeNull();
    expect(metrics.riseTime ?? 0).toBeCloseTo(riseAnalytic, 2);
    expect(metrics.settlingTime).not.toBeNull();
    expect(metrics.settlingTime ?? 0).toBeCloseTo(settleAnalytic, 2);
    expect(metrics.steadyStateError ?? 1).toBeLessThan(1e-4);
    expect(metrics.settled).toBe(true);
  });

  it("matches analytic underdamped overshoot", () => {
    const zeta = 0.4;
    const wn = 6;
    const wd = wn * Math.sqrt(1 - zeta * zeta);
    const y0 = 0;
    const yf = 1;
    const samples = sampleSignal((t) => {
      const decay = Math.exp(-zeta * wn * t);
      return 1 - decay * (Math.cos(wd * t) + ((zeta * wn) / wd) * Math.sin(wd * t));
    }, 3, 0.0005);

    const metrics = computeStepResponseMetrics(samples, y0, yf);
    const overshootAnalytic = Math.exp((-zeta * Math.PI) / Math.sqrt(1 - zeta * zeta)) * 100;

    expect(metrics.overshootPct).not.toBeNull();
    expect(metrics.overshootPct ?? 0).toBeCloseTo(overshootAnalytic, 0);
    expect(metrics.riseTime).not.toBeNull();
    expect((metrics.riseTime ?? 0) > 0).toBe(true);
    expect(metrics.settled).toBe(true);
  });

  it("reports steady-state error for a biased response", () => {
    const samples = sampleSignal(() => 0.92, 1, 0.01);
    const metrics = computeStepResponseMetrics(samples, 0, 1);
    expect(metrics.steadyStateError).toBeCloseTo(0.08, 10);
    expect(metrics.settled).toBe(false);
  });
});
