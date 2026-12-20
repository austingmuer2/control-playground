import { describe, expect, it } from "vitest";
import { formatFlightStatus } from "../src/advisor/flightStatus";

describe("live flight-status formatter", () => {
  it("names crashed controllers, the saturation cause, and the survivor", () => {
    const text = formatFlightStatus({
      hoverTwr: 1.3,
      agents: [
        { id: "pid", crashed: true, diverged: false, saturationFraction: 1, peakTiltDeg: 28, settled: false },
        { id: "lqr", crashed: false, diverged: false, saturationFraction: 0.2, peakTiltDeg: 12, settled: true },
        { id: "mpc", crashed: true, diverged: false, saturationFraction: 0.96, peakTiltDeg: 31, settled: false },
      ],
    });
    expect(text).toBe(
      "PID and MPC crashed after hitting 100% motor saturation (Hover TWR 1.30× leaves too little climb/recovery margin); LQR recovered.",
    );
  });

  it("explains divergence from excessive tilt and ESC lag", () => {
    const text = formatFlightStatus({
      hoverTwr: 2.0,
      motorTauS: 0.085,
      agents: [
        { id: "pid", crashed: false, diverged: true, saturationFraction: 0.3, peakTiltDeg: 81, settled: false },
        { id: "lqr", crashed: false, diverged: false, saturationFraction: 0.1, peakTiltDeg: 14, settled: true },
        { id: "mpc", crashed: false, diverged: false, saturationFraction: 0.1, peakTiltDeg: 11, settled: true },
      ],
    });
    expect(text).toMatch(/PID diverged from excessive tilt \/ ESC lag/);
    expect(text).toMatch(/LQR and MPC recovered/);
  });

  it("separates crashed controllers from diverged ones", () => {
    const text = formatFlightStatus({
      hoverTwr: 0.93,
      agents: [
        { id: "pid", crashed: true, diverged: false, saturationFraction: 1, peakTiltDeg: 22, settled: false },
        { id: "lqr", crashed: false, diverged: true, saturationFraction: 1, peakTiltDeg: 80, settled: false },
        { id: "mpc", crashed: true, diverged: false, saturationFraction: 1, peakTiltDeg: 18, settled: false },
      ],
    });
    expect(text).toMatch(/^PID and MPC crashed and LQR diverged after hitting 100% motor saturation/);
    expect(text).toMatch(/no controller recovered/);
  });

  it("says when every active controller settled cleanly", () => {
    const text = formatFlightStatus({
      hoverTwr: 3.06,
      agents: [
        { id: "pid", crashed: false, diverged: false, saturationFraction: 0.02, peakTiltDeg: 8, settled: true },
        { id: "lqr", crashed: false, diverged: false, saturationFraction: 0.01, peakTiltDeg: 6, settled: true },
        { id: "mpc", crashed: false, diverged: false, saturationFraction: 0.01, peakTiltDeg: 5, settled: true },
      ],
    });
    expect(text).toBe("All 3 controllers settled cleanly at waypoint");
  });
});
