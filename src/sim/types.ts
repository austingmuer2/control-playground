/** Planar 2D quadrotor state. z is altitude (positive up), θ is tilt (CCW positive). */
export interface QuadState {
  x: number;
  z: number;
  theta: number;
  vx: number;
  vz: number;
  omega: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface RotorThrusts {
  left: number;
  right: number;
}

export interface WindForce {
  fx: number;
  fz: number;
  /** Optional aerodynamic pitching / weathercock torque about the planar CG (N·m). */
  torque?: number;
}

export interface QuadParams {
  mass: number;
  inertia: number;
  armLength: number;
  gravity: number;
  maxThrustPerRotor: number;
  minThrustPerRotor: number;
  linearDrag: number;
  angularDrag: number;
  maxTilt: number;
  /** First-order ESC/motor lag time constant (seconds). 0 disables lag. */
  motorTau: number;
  /** Wing planform used for hover-gust drag on winged VTOL / fixed-wing plants. */
  hoverWingAreaM2?: number;
  hoverSideAreaM2?: number;
  hoverCd?: number;
  /** Wing/tail center-of-pressure minus CG, metres, planar +x / +z. */
  hoverCpDxM?: number;
  hoverCpDzM?: number;
}

export interface Accel {
  ax: number;
  az: number;
  alpha: number;
}
