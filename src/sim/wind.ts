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

  trigger(strength: number, directionRad: number, decayTau = DEFAULT_GUST.decayTau): void {
    this.strength = Math.max(0, strength);
    this.directionRad = directionRad;
    this.decayTau = Math.max(1e-3, decayTau);
    this.age = 0;
    this.active = this.strength > 0;
    this.applyForce();
  }

  clear(): void {
    this.active = false;
    this.age = 0;
    this.strength = 0;
    this.fx = 0;
    this.fz = 0;
  }

  step(dt: number): void {
    if (!this.active) {
      this.fx = 0;
      this.fz = 0;
      return;
    }
    this.age += dt;
    this.applyForce();
    if (this.magnitude() < 1e-3) {
      this.clear();
    }
  }

  force(): WindForce {
    return { fx: this.fx, fz: this.fz };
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
    if (!this.active) {
      this.fx = 0;
      this.fz = 0;
      return;
    }
    const mag = this.strength * Math.exp(-this.age / this.decayTau);
    this.fx = mag * Math.cos(this.directionRad);
    this.fz = mag * Math.sin(this.directionRad);
  }
}
