import type { CadAnalysis, RotorStation } from "../cad/types";

export interface AllocationReport {
  rotorCount: number;
  hoverThrottle: number;
  hoverFeasible: boolean;
  rollMargin: number;
  pitchMargin: number;
  yawMargin: number;
  matrix: number[][];
  motorOut: MotorOutCase[];
  survivesSingleMotorOut: boolean;
}

export interface MotorOutCase {
  motor: string;
  hoverFeasible: boolean;
  rollAuthority: number;
  pitchAuthority: number;
  yawAuthority: number;
  survives: boolean;
}

const GRAVITY = 9.81;

export function analyzeAllocation(cad: CadAnalysis): AllocationReport {
  const rotors = cad.rotors.length > 0 ? cad.rotors : fallbackRotors(cad);
  const tmax = cad.propulsion.maxThrustPerMotorN;
  const mass = cad.assembly.massKg;
  const weight = mass * GRAVITY;
  const matrix = effectivenessMatrix(rotors, cad.assembly.centroid, cad.propulsion.propDiameterM);
  const hoverThrottle = rotors.length > 0 ? weight / (rotors.length * Math.max(1e-6, tmax)) : Infinity;
  const hoverFeasible = hoverThrottle <= 1 + 1e-9;
  const authority = axisAuthority(matrix, tmax, hoverThrottle);
  const motorOut = rotors.map((_, index) => evaluateMotorOut(rotors, index, cad, tmax, weight));
  const survivesSingleMotorOut = motorOut.length > 0 && motorOut.every((row) => row.survives);

  return {
    rotorCount: rotors.length,
    hoverThrottle,
    hoverFeasible,
    rollMargin: authority.roll,
    pitchMargin: authority.pitch,
    yawMargin: authority.yaw,
    matrix,
    motorOut,
    survivesSingleMotorOut,
  };
}

export function effectivenessMatrix(rotors: RotorStation[], cg: { x: number; y: number; z: number }, propDiameterM: number): number[][] {
  const yawGain = 0.016 * Math.max(0.05, propDiameterM);
  const thrust: number[] = [];
  const roll: number[] = [];
  const pitch: number[] = [];
  const yaw: number[] = [];
  for (const rotor of rotors) {
    const x = rotor.position.x - cg.x;
    const y = rotor.position.y - cg.y;
    thrust.push(1);
    roll.push(y);
    pitch.push(-x);
    yaw.push(rotor.spin * yawGain);
  }
  return [thrust, roll, pitch, yaw];
}

function axisAuthority(matrix: number[][], tmax: number, hoverThrottle: number): { roll: number; pitch: number; yaw: number } {
  const spare = Math.max(0, 1 - hoverThrottle) * tmax;
  const rollArm = rms(matrix[1] ?? []);
  const pitchArm = rms(matrix[2] ?? []);
  const yawArm = rms(matrix[3] ?? []);
  const n = Math.max(1, matrix[0]?.length ?? 1);
  return {
    roll: spare * rollArm * n,
    pitch: spare * pitchArm * n,
    yaw: spare * yawArm * n,
  };
}

function evaluateMotorOut(
  rotors: RotorStation[],
  lost: number,
  cad: CadAnalysis,
  tmax: number,
  weight: number,
): MotorOutCase {
  const remaining = rotors.filter((_, index) => index !== lost);
  const hoverFeasible = remainingHoverFeasible(remaining, cad, tmax, weight);
  const matrix = effectivenessMatrix(remaining, cad.assembly.centroid, cad.propulsion.propDiameterM);
  const hoverThrottle = remaining.length > 0 ? weight / (remaining.length * tmax) : Infinity;
  const authority = axisAuthority(matrix, tmax, Math.min(hoverThrottle, 1));
  const survives = hoverFeasible && authority.roll > 0.02 && authority.pitch > 0.02;
  return {
    motor: rotors[lost]!.name,
    hoverFeasible,
    rollAuthority: authority.roll,
    pitchAuthority: authority.pitch,
    yawAuthority: authority.yaw,
    survives,
  };
}

function remainingHoverFeasible(
  rotors: RotorStation[],
  cad: CadAnalysis,
  tmax: number,
  weight: number,
): boolean {
  if (rotors.length < 3) return false;
  // Motor-out hover prioritizes lift, roll, and pitch. Yaw may be relaxed.
  const matrix = effectivenessMatrix(rotors, cad.assembly.centroid, cad.propulsion.propDiameterM).slice(0, 3);
  const target = [weight, 0, 0];
  const thrusts = unconstrainedAllocate(matrix, target);
  if (thrusts.some((thrust) => thrust < 0.02 || thrust > tmax + 1e-6)) return false;
  const achieved = mix(matrix, thrusts);
  const err = Math.hypot(achieved[0]! - weight, achieved[1]!, achieved[2]!);
  return err < 0.08 * weight;
}

function unconstrainedAllocate(matrix: number[][], wrench: number[]): number[] {
  const rows = matrix.length;
  const n = matrix[0]?.length ?? 0;
  const bbt = Array.from({ length: rows }, () => new Array<number>(rows).fill(0));
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      let sum = 0;
      for (let k = 0; k < n; k += 1) sum += matrix[i]![k]! * matrix[j]![k]!;
      bbt[i]![j] = sum + (i === j ? 1e-9 : 0);
    }
  }
  const y = solveSquare(bbt, wrench);
  const thrusts = new Array<number>(n).fill(0);
  for (let k = 0; k < n; k += 1) {
    let sum = 0;
    for (let i = 0; i < rows; i += 1) sum += matrix[i]![k]! * y[i]!;
    thrusts[k] = sum;
  }
  return thrusts;
}

function mix(matrix: number[][], thrusts: number[]): number[] {
  return matrix.map((row) => row.reduce((sum, gain, i) => sum + gain * thrusts[i]!, 0));
}

function solveSquare(a: number[][], b: number[]): number[] {
  const n = a.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < n; i += 1) {
    let pivot = i;
    for (let r = i + 1; r < n; r += 1) {
      if (Math.abs(m[r]![i]!) > Math.abs(m[pivot]![i]!)) pivot = r;
    }
    [m[i], m[pivot]] = [m[pivot]!, m[i]!];
    const diag = m[i]![i] || 1e-12;
    for (let c = i; c <= n; c += 1) m[i]![c]! /= diag;
    for (let r = 0; r < n; r += 1) {
      if (r === i) continue;
      const f = m[r]![i]!;
      for (let c = i; c <= n; c += 1) m[r]![c]! -= f * m[i]![c]!;
    }
  }
  return m.map((row) => row[n]!);
}

function rms(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length);
}

function fallbackRotors(cad: CadAnalysis): RotorStation[] {
  const n = cad.layout === "octorotor" ? 8 : cad.layout === "hexrotor" ? 6 : 4;
  const arm = 0.18;
  const rotors: RotorStation[] = [];
  for (let i = 0; i < n; i += 1) {
    const angle = (i / n) * Math.PI * 2 + Math.PI / n;
    rotors.push({
      name: `motor${i + 1}`,
      position: {
        x: cad.assembly.centroid.x + arm * Math.cos(angle),
        y: cad.assembly.centroid.y + arm * Math.sin(angle),
        z: cad.assembly.centroid.z,
      },
      spin: i % 2 === 0 ? 1 : -1,
    });
  }
  return rotors;
}
