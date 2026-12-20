import { clamp } from "./params";
import type { FaultConfig } from "./faults";
import { effectivenessFromFaults, thrustCeilingScale } from "./faults";
import type { QuadParams, RotorThrusts } from "./types";

/**
 * Actuator layer: battery ceiling, first-order motor lag, then effectiveness.
 * Sits between the mixer command and the plant.
 */
export class ActuatorModel {
  private left = 0;
  private right = 0;

  reset(hoverPerRotor: number): void {
    this.left = hoverPerRotor;
    this.right = hoverPerRotor;
  }

  getActual(): RotorThrusts {
    return { left: this.left, right: this.right };
  }

  step(command: RotorThrusts, params: QuadParams, faults: FaultConfig, dt: number): RotorThrusts {
    const ceiling = params.maxThrustPerRotor * thrustCeilingScale(faults);
    const floor = params.minThrustPerRotor;
    const cmdL = clamp(command.left, floor, ceiling);
    const cmdR = clamp(command.right, floor, ceiling);

    const tau = faults.motorLag ? Math.max(0, params.motorTau) : 0;
    if (tau > 1e-6) {
      const a = Math.exp(-dt / tau);
      this.left = a * this.left + (1 - a) * cmdL;
      this.right = a * this.right + (1 - a) * cmdR;
    } else {
      this.left = cmdL;
      this.right = cmdR;
    }

    this.left = clamp(this.left, floor, ceiling);
    this.right = clamp(this.right, floor, ceiling);

    const eta = effectivenessFromFaults(faults);
    return {
      left: eta.left * this.left,
      right: eta.right * this.right,
    };
  }
}
