import type { QuadParams } from "./types";

/**
 * Generic textbook planar-quadrotor parameters.
 * Mass and inertia are representative of a small ~0.5 kg airframe;
 * they are not taken from any flight vehicle or partner dataset.
 */
export const DEFAULT_PARAMS: QuadParams = {
  mass: 0.5,
  inertia: 0.0023,
  armLength: 0.17,
  gravity: 9.81,
  maxThrustPerRotor: 7.5,
  minThrustPerRotor: 0,
  linearDrag: 0.12,
  angularDrag: 0.008,
  maxTilt: (25 * Math.PI) / 180,
  motorTau: 0,
};

export function cloneParams(params: QuadParams): QuadParams {
  return { ...params };
}

export const PHYSICS_HZ = 240;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
export const RENDER_HZ = 60;

export const DEFAULT_HOVER_X = 0;
export const DEFAULT_HOVER_Z = 2.5;

export function hoverThrustTotal(params: QuadParams = DEFAULT_PARAMS): number {
  return params.mass * params.gravity;
}

export function hoverThrustPerRotor(params: QuadParams = DEFAULT_PARAMS): number {
  return hoverThrustTotal(params) / 2;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function cloneState(state: {
  x: number;
  z: number;
  theta: number;
  vx: number;
  vz: number;
  omega: number;
}): {
  x: number;
  z: number;
  theta: number;
  vx: number;
  vz: number;
  omega: number;
} {
  return {
    x: state.x,
    z: state.z,
    theta: state.theta,
    vx: state.vx,
    vz: state.vz,
    omega: state.omega,
  };
}
