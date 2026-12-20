import { Mulberry32 } from "../math/prng";
import type { WindForce } from "./types";

export interface GustConfig {
  strength: number;
  directionRad: number;
  decayTau: number;
}

const DEFAULT_GUST: GustConfig = {
  strength: 2.4,
  directionRad: 0,
  decayTau: 0.55,
};

/**
 * Decaying wind-gust pulse. Direction 0 rad is +x (right); π/2 is +z (up).
 * Force magnitude is `strength * exp(−age / decayTau)` while the gust is active.
 */
export class WindModel {
  private strength = 0;
  private directionRad = 0;
  private decayTau = DEFAULT_GUST.decayTau;
  private age = 0;
  private active = false;
  private fx = 0;
  private fz = 0;
  private torque = 0;
  private gustTorque = 0;
  private steadyFx = 0;
  private steadyFz = 0;
  private steadyTorque = 0;
  private turbulence = 0;
  private ouX = 0;
  private ouZ = 0;
  private storm = false;
  private stormTimer = 0;
  private rng = new Mulberry32(1);

  trigger(strength: number, directionRad: number, decayTau = DEFAULT_GUST.decayTau, torque = 0): void {
    this.strength = Math.max(0, strength);
    this.directionRad = directionRad;
    this.decayTau = Math.max(1e-3, decayTau ?? DEFAULT_GUST.decayTau);
    this.gustTorque = torque;
    this.age = 0;
    this.active = this.strength > 0 || Math.abs(torque) > 0;
    this.applyForce();
  }

  triggerLoads(fx: number, fz: number, torque = 0, decayTau = DEFAULT_GUST.decayTau): void {
    const strength = Math.hypot(fx, fz);
    const directionRad = strength > 1e-9 ? Math.atan2(fz, fx) : 0;
    this.trigger(strength, directionRad, decayTau, torque);
  }

  setSteady(fx: number, fz: number, torque = 0): void {
    this.steadyFx = fx;
    this.steadyFz = fz;
    this.steadyTorque = torque;
    this.applyForce();
  }

  setTurbulence(sigma: number, seed = 1): void {
    this.turbulence = Math.max(0, sigma);
    this.rng.reset(seed);
    this.ouX = 0;
    this.ouZ = 0;
  }

  setStorm(enabled: boolean, seed = 7): void {
    this.storm = enabled;
    this.stormTimer = 0;
    this.rng.reset(seed);
  }

  clear(): void {
    this.active = false;
    this.age = 0;
    this.strength = 0;
    this.fx = 0;
    this.fz = 0;
    this.torque = 0;
    this.gustTorque = 0;
    this.steadyFx = 0;
    this.steadyFz = 0;
    this.steadyTorque = 0;
    this.turbulence = 0;
    this.ouX = 0;
    this.ouZ = 0;
    this.storm = false;
    this.stormTimer = 0;
  }

  step(dt: number): void {
    if (this.storm) {
      this.stormTimer += dt;
      if (this.stormTimer > 0.85) {
        this.stormTimer = 0;
        const dir = this.rng.next() * Math.PI * 2;
        this.trigger(2.2 + 2.4 * this.rng.next(), dir, 0.4);
      }
    }
    if (this.turbulence > 0) {
      const tau = 0.45;
      const decay = Math.exp(-dt / tau);
      const kick = this.turbulence * Math.sqrt(Math.max(0, 1 - decay * decay));
      this.ouX = decay * this.ouX + kick * this.rng.gaussian();
      this.ouZ = decay * this.ouZ + kick * this.rng.gaussian();
    } else {
      this.ouX = 0;
      this.ouZ = 0;
    }
    if (this.active) {
      this.age += dt;
      if (this.strength * Math.exp(-this.age / this.decayTau) < 1e-3) {
        this.active = false;
        this.strength = 0;
        this.gustTorque = 0;
      }
    }
    this.applyForce();
  }

  force(): WindForce {
    return { fx: this.fx, fz: this.fz, torque: this.torque };
  }

  magnitude(): number {
    return Math.hypot(this.fx, this.fz);
  }

  isActive(): boolean {
    return this.active;
  }

  snapshot(): {
    active: boolean;
    fx: number;
    fz: number;
    magnitude: number;
    directionRad: number;
    age: number;
  } {
    return {
      active: this.active,
      fx: this.fx,
      fz: this.fz,
      magnitude: this.magnitude(),
      directionRad: this.directionRad,
      age: this.age,
    };
  }

  private applyForce(): void {
    let gx = 0;
    let gz = 0;
    if (this.active) {
      const mag = this.strength * Math.exp(-this.age / this.decayTau);
      gx = mag * Math.cos(this.directionRad);
      gz = mag * Math.sin(this.directionRad);
    }
    const decay = this.active ? Math.exp(-this.age / this.decayTau) : 0;
    this.fx = gx + this.steadyFx + this.ouX;
    this.fz = gz + this.steadyFz + this.ouZ;
    this.torque = this.gustTorque * decay + this.steadyTorque;
  }
}
