import { describe, expect, it } from "vitest";
import { defaultConfig, parseConfig, roundTrip, serializeConfig } from "../src/ui/urlConfig";

describe("shareable URL config", () => {
  it("round-trips vehicle, controllers, gains, faults, and scenario", () => {
    const cfg = defaultConfig();
    cfg.mode = "arena";
    cfg.vehicle = "cargo";
    cfg.params.mass = 2.15;
    cfg.params.motorTau = 0.04;
    cfg.enabled.mpc = false;
    cfg.faults.motorSide = "left";
    cfg.faults.motorLoss = 0.35;
    cfg.faults.batterySag = 0.2;
    cfg.faults.sensorLagMs = 100;
    cfg.faults.gpsDropout = true;
    cfg.scenario = "motor-loss";
    cfg.gains.x.kp = 0.41;
    cfg.lqr.qScale = 1.4;
    const restored = roundTrip(cfg);
    expect(restored.vehicle).toBe("cargo");
    expect(restored.params.mass).toBeCloseTo(2.15, 3);
    expect(restored.params.motorTau).toBeCloseTo(0.04, 3);
    expect(restored.enabled.mpc).toBe(false);
    expect(restored.faults.motorSide).toBe("left");
    expect(restored.faults.motorLoss).toBeCloseTo(0.35, 3);
    expect(restored.faults.gpsDropout).toBe(true);
    expect(restored.scenario).toBe("motor-loss");
    expect(restored.gains.x.kp).toBeCloseTo(0.41, 3);
    expect(restored.lqr.qScale).toBeCloseTo(1.4, 3);
  });

  it("parses a query string produced by serializeConfig", () => {
    const query = serializeConfig(defaultConfig());
    const parsed = parseConfig(`?${query}`);
    expect(parsed.version).toBe(2);
    expect(parsed.mode).toBe("arena");
  });

  it("parses replay mode and verdict banner fields", () => {
    const parsed = parseConfig("?mode=replay&verdict=warn&layout=quadrotor&twr=1.82&summary=thin+margin");
    expect(parsed.mode).toBe("replay");
    expect(parsed.verdict).toBe("warn");
    expect(parsed.layout).toBe("quadrotor");
    expect(parsed.twr).toBeCloseTo(1.82, 5);
  });
});
