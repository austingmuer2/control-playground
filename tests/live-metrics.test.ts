import { describe, expect, it } from "vitest";
import { StepResponseTracker } from "../src/metrics/stepResponse";

describe("live step-response tracker", () => {
  it("reports nonzero overshoot when the signed projection passes the target", () => {
    const tracker = new StepResponseTracker();
    tracker.reset(0, 0, 2.5, 2, 2.5);
    tracker.observe(0.2, 1.0, 2.5, 0.1);
    tracker.observe(0.4, 2.3, 2.5, 0.05);
    tracker.observe(0.6, 2.1, 2.5, 0.02);
    const snap = tracker.snapshot();
    expect(snap.overshootPct).not.toBeNull();
    expect(snap.overshootPct ?? 0).toBeGreaterThan(10);
    expect(snap.projectionProgress).toBeGreaterThan(1);
    expect(snap.x.overshootPct).toBeGreaterThan(10);
  });

  it("does not pin overshoot at 0% for a Euclidean overshooting path", () => {
    const tracker = new StepResponseTracker();
    tracker.reset(0, 0, 0, 1, 0);
    for (let i = 0; i <= 20; i += 1) {
      const x = i <= 12 ? i / 10 : 1.2 - (i - 12) * 0.02;
      tracker.observe(i * 0.05, x, 0, 0);
    }
    expect(tracker.snapshot().overshootPct ?? 0).toBeGreaterThan(5);
  });

  it("computes per-axis rise, settle, and steady-state error", () => {
    const tracker = new StepResponseTracker();
    tracker.reset(0, 0, 1, 1, 2);
    for (let i = 0; i <= 80; i += 1) {
      const t = i * 0.05;
      const x = 1 - Math.exp(-t / 0.25);
      const z = 1 + (1 - Math.exp(-t / 0.3));
      tracker.observe(t, x, z, 0.02);
    }
    const snap = tracker.snapshot();
    expect(snap.x.riseTime).not.toBeNull();
    expect(snap.z.riseTime).not.toBeNull();
    expect(snap.x.steadyStateError).toBeLessThan(0.03);
    expect(snap.z.steadyStateError).toBeLessThan(0.03);
    expect(snap.x.settled).toBe(true);
    expect(snap.z.settled).toBe(true);
    expect(snap.peakTiltDeg ?? 0).toBeGreaterThan(0);
  });
});
