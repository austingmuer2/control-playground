import { describe, expect, it } from "vitest";
import { thrustPlumeSize } from "../src/render/plume";

describe("thrust plume scaling", () => {
  it("sizes plumes by throttle fraction and rotor span, not raw newtons", () => {
    const rotorSpan = 12;
    const mini = thrustPlumeSize(3.75, 7.5, rotorSpan);
    const heavy = thrustPlumeSize(197.5, 395, rotorSpan);
    expect(mini.throttle).toBeCloseTo(0.5, 6);
    expect(heavy.throttle).toBeCloseTo(0.5, 6);
    expect(heavy.length).toBeCloseTo(mini.length, 6);
    expect(heavy.width).toBeCloseTo(mini.width, 6);
    expect(heavy.length).toBeLessThan(rotorSpan * 4);
    expect(heavy.width).toBeLessThan(rotorSpan);
  });

  it("clamps throttle and grows with rendered rotor size", () => {
    const idle = thrustPlumeSize(-4, 200, 12);
    const full = thrustPlumeSize(800, 200, 12);
    const larger = thrustPlumeSize(100, 200, 24);
    expect(idle.throttle).toBe(0);
    expect(full.throttle).toBe(1);
    expect(full.length).toBeGreaterThan(idle.length);
    expect(larger.length).toBeCloseTo(thrustPlumeSize(100, 200, 12).length * 2, 6);
    expect(larger.width).toBeCloseTo(thrustPlumeSize(100, 200, 12).width * 2, 6);
  });
});
