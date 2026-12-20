import { describe, expect, it } from "vitest";
import { ActuatorModel } from "../src/sim/actuators";
import { DEFAULT_FAULTS } from "../src/sim/faults";
import { LockstepArena } from "../src/sim/lockstep";
import { DEFAULT_PARAMS, hoverThrustPerRotor, PHYSICS_DT } from "../src/sim/params";
import { hoverState } from "../src/sim/quadrotor";
import { SensorSuite } from "../src/sim/sensors";

describe("fault injection", () => {
  it("reduces realized thrust under motor loss", () => {
    const actuators = new ActuatorModel();
    const hover = hoverThrustPerRotor();
    actuators.reset(hover);
    const healthy = actuators.step({ left: hover, right: hover }, DEFAULT_PARAMS, DEFAULT_FAULTS, PHYSICS_DT);
    const faulted = actuators.step(
      { left: hover, right: hover },
      DEFAULT_PARAMS,
      { ...DEFAULT_FAULTS, motorSide: "right", motorLoss: 0.35 },
      PHYSICS_DT,
    );
    expect(faulted.right).toBeCloseTo(healthy.right * 0.65, 6);
    expect(faulted.left).toBeCloseTo(healthy.left, 6);
  });

  it("lags rotor thrust when ESC lag is enabled", () => {
    const actuators = new ActuatorModel();
    actuators.reset(0);
    const params = { ...DEFAULT_PARAMS, motorTau: 0.05 };
    const stepped = actuators.step(
      { left: 4, right: 4 },
      params,
      { ...DEFAULT_FAULTS, motorLag: true },
      PHYSICS_DT,
    );
    expect(stepped.left).toBeGreaterThan(0);
    expect(stepped.left).toBeLessThan(4);
  });

  it("drops the thrust ceiling under battery sag", () => {
    const actuators = new ActuatorModel();
    actuators.reset(0);
    const out = actuators.step(
      { left: 20, right: 20 },
      DEFAULT_PARAMS,
      { ...DEFAULT_FAULTS, batterySag: 0.4 },
      PHYSICS_DT,
    );
    expect(out.left).toBeLessThanOrEqual(DEFAULT_PARAMS.maxThrustPerRotor * 0.6 + 1e-9);
  });

  it("delays and noises sensor observations", () => {
    const sensors = new SensorSuite(3, hoverState());
    const faults = { ...DEFAULT_FAULTS, sensorLagMs: 50, imuNoise: 0.05, useEstimator: false };
    let last = hoverState();
    for (let i = 0; i < 40; i += 1) {
      const truth = hoverState(i * 0.01, 2.5);
      last = sensors.observe(i * PHYSICS_DT, truth, faults, PHYSICS_DT);
    }
    expect(Number.isFinite(last.x)).toBe(true);
    expect(Math.abs(last.theta) + Math.abs(last.omega)).toBeGreaterThan(0);
  });

  it("freezes position during GPS dropout", () => {
    const sensors = new SensorSuite(9, hoverState(0, 2.5));
    const faults = { ...DEFAULT_FAULTS, gpsDropout: true, gpsDropoutSeconds: 1, useEstimator: false };
    sensors.observe(0, hoverState(0, 2.5), faults, PHYSICS_DT);
    const dropped = sensors.observe(0.2, hoverState(1.5, 3.5), faults, PHYSICS_DT);
    expect(dropped.x).toBeCloseTo(0, 6);
    expect(dropped.z).toBeCloseTo(2.5, 6);
  });

  it("applies the same motor fault to every lockstep agent", () => {
    const arena = new LockstepArena({ controllers: ["pid", "lqr"] });
    arena.setFaults({ ...DEFAULT_FAULTS, motorSide: "right", motorLoss: 0.35 });
    arena.setTarget(0.6, 2.7);
    for (let i = 0; i < 240; i += 1) arena.step();
    const snap = arena.snapshot();
    expect(snap.agents).toHaveLength(2);
    expect(snap.faults.motorLoss).toBe(0.35);
  });
});
