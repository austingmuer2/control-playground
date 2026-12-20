import { clamp } from "./params";
import type { Accel, QuadParams, QuadState, RotorThrusts, WindForce } from "./types";

const ZERO_WIND: WindForce = { fx: 0, fz: 0 };

export function clampRotorThrust(thrust: number, params: QuadParams): number {
  return clamp(thrust, params.minThrustPerRotor, params.maxThrustPerRotor);
}

export function clampRotors(thrusts: RotorThrusts, params: QuadParams): RotorThrusts {
  return {
    left: clampRotorThrust(thrusts.left, params),
    right: clampRotorThrust(thrusts.right, params),
  };
}

/**
 * Continuous-time planar quadrotor dynamics.
 *
 * World frame: +x right, +z up. Tilt θ is positive counter-clockwise, so a
 * positive tilt points the thrust vector toward −x:
 *
 *   ẍ = −(T/m) sin θ − (c_x/m) ẋ + F_wx / m
 *   z̈ =  (T/m) cos θ − g − (c_z/m) ż + F_wz / m
 *   θ̈ = τ / I − (c_θ/I) ω
 *
 * with T = T_L + T_R and τ = ℓ (T_R − T_L).
 */
export function accelerations(
  state: QuadState,
  thrusts: RotorThrusts,
  params: QuadParams,
  wind: WindForce = ZERO_WIND,
): Accel {
  const left = clampRotorThrust(thrusts.left, params);
  const right = clampRotorThrust(thrusts.right, params);
  const total = left + right;
  const torque = params.armLength * (right - left);

  const ax =
    -(total / params.mass) * Math.sin(state.theta) -
    (params.linearDrag / params.mass) * state.vx +
    wind.fx / params.mass;
  const az =
    (total / params.mass) * Math.cos(state.theta) -
    params.gravity -
    (params.linearDrag / params.mass) * state.vz +
    wind.fz / params.mass;
  const alpha =
    torque / params.inertia -
    (params.angularDrag / params.inertia) * state.omega +
    (wind.torque ?? 0) / params.inertia;

  return { ax, az, alpha };
}

export function derivatives(
  state: QuadState,
  thrusts: RotorThrusts,
  params: QuadParams,
  wind: WindForce = ZERO_WIND,
): QuadState {
  const { ax, az, alpha } = accelerations(state, thrusts, params, wind);
  return {
    x: state.vx,
    z: state.vz,
    theta: state.omega,
    vx: ax,
    vz: az,
    omega: alpha,
  };
}

function addScaled(a: QuadState, b: QuadState, scale: number): QuadState {
  return {
    x: a.x + b.x * scale,
    z: a.z + b.z * scale,
    theta: a.theta + b.theta * scale,
    vx: a.vx + b.vx * scale,
    vz: a.vz + b.vz * scale,
    omega: a.omega + b.omega * scale,
  };
}

/** Classic RK4 step with zero-order-hold rotor thrusts and wind over dt. */
export function rk4Step(
  state: QuadState,
  thrusts: RotorThrusts,
  params: QuadParams,
  dt: number,
  wind: WindForce = ZERO_WIND,
): QuadState {
  const k1 = derivatives(state, thrusts, params, wind);
  const k2 = derivatives(addScaled(state, k1, dt / 2), thrusts, params, wind);
  const k3 = derivatives(addScaled(state, k2, dt / 2), thrusts, params, wind);
  const k4 = derivatives(addScaled(state, k3, dt), thrusts, params, wind);

  return {
    x: state.x + (dt / 6) * (k1.x + 2 * k2.x + 2 * k3.x + k4.x),
    z: state.z + (dt / 6) * (k1.z + 2 * k2.z + 2 * k3.z + k4.z),
    theta: state.theta + (dt / 6) * (k1.theta + 2 * k2.theta + 2 * k3.theta + k4.theta),
    vx: state.vx + (dt / 6) * (k1.vx + 2 * k2.vx + 2 * k3.vx + k4.vx),
    vz: state.vz + (dt / 6) * (k1.vz + 2 * k2.vz + 2 * k3.vz + k4.vz),
    omega: state.omega + (dt / 6) * (k1.omega + 2 * k2.omega + 2 * k3.omega + k4.omega),
  };
}

export function hoverState(x = 0, z = 2.5): QuadState {
  return { x, z, theta: 0, vx: 0, vz: 0, omega: 0 };
}
