import { hoverTwr } from "../analysis/chokepoints";
import { autoScalePid, gainsDiffer } from "./pidScale";
import { realisticEscTauS } from "./scaleControllers";
import type { AdvisorInput, DesignClass, StressTestResult, SuggestedFix } from "./types";

export const TARGET_TWR = 2.0;

export function suggestFixes(
  input: AdvisorInput,
  classification: DesignClass,
  tests: StressTestResult[],
): SuggestedFix[] {
  const fixes: SuggestedFix[] = [];
  const twr = hoverTwr(input.params);
  const failing = tests.filter((test) => test.grade !== "pass").map((test) => test.name);

  if (twr < TARGET_TWR) {
    const neededTotal = TARGET_TWR * input.params.mass * input.params.gravity;
    const rotorCount = Math.max(2, input.rotorCount ?? 2);
    const motorsPerPair = rotorCount / 2;
    const currentPerMotor = input.params.maxThrustPerRotor / motorsPerPair;
    const neededPerMotor = neededTotal / rotorCount;
    if (neededPerMotor > currentPerMotor + 0.05) {
      const nextPerMotor = Math.max(currentPerMotor, Math.ceil(neededPerMotor * 10) / 10);
      const next = nextPerMotor * motorsPerPair;
      const nextTwr = (2 * next) / (input.params.mass * input.params.gravity);
      const nextTilt = Math.max(input.params.maxTilt, (25 * Math.PI) / 180);
      const stretchedArm = Math.round(input.params.armLength * 1.45 * 1000) / 1000;
      const nextArm =
        input.params.armLength < 0.45 ? Math.min(0.45, Math.max(input.params.armLength, stretchedArm)) : input.params.armLength;
      fixes.push({
        id: "raise-thrust",
        title: "Increase Max Rotor Thrust",
        change: thrustChangeLabel(currentPerMotor, nextPerMotor, input.params.maxThrustPerRotor, next, rotorCount, twr, nextTwr),
        why: `Hover and recovery need spare thrust. ${failing.join(", ") || "The stress suite"} saturates the current ceiling. Apply also opens Max Tilt to 25° and, on short-arm trainers, lengthens the arm so motor-loss recovery has attitude authority.`,
        apply: {
          params: {
            maxThrustPerRotor: next,
            maxTilt: nextTilt,
            armLength: nextArm,
          },
          autoScalePid: true,
        },
      });
    }
    const massForTarget = (2 * input.params.maxThrustPerRotor) / (TARGET_TWR * input.params.gravity);
    if (massForTarget < input.params.mass - 0.02) {
      const nextMass = Math.max(0.15, Math.round(massForTarget * 100) / 100);
      const floor = input.massFloorKg ?? input.params.mass * 0.5;
      if (nextMass + 1e-9 >= floor) {
        fixes.push({
          id: "reduce-mass",
          title: "Reduce Mass",
          change: `Reduce Mass: ${input.params.mass.toFixed(2)} kg → ${nextMass.toFixed(2)} kg`,
          why: "Cutting mass raises Hover TWR to the 2.0× stress-suite target without changing the motors.",
          apply: { params: { mass: nextMass } },
        });
      }
    }
  }

  const motorTest = tests.find((test) => test.id === "motor");
  if (motorTest && motorTest.grade !== "pass") {
    const stretchedArm = Math.round(input.params.armLength * 1.27 * 1000) / 1000;
    const nextArm =
      input.params.armLength < 0.45 ? Math.min(0.45, Math.max(input.params.armLength, stretchedArm)) : input.params.armLength;
    if (nextArm > input.params.armLength + 0.004) {
      const pct = Math.round((nextArm / input.params.armLength - 1) * 100);
      fixes.push({
        id: "extend-arm",
        title: "Extend Arm Length",
        change: `Extend Arm Length: ${input.params.armLength.toFixed(2)} m → ${nextArm.toFixed(2)} m (+${pct}% pitch authority for motor-loss recovery)`,
        why: "A longer arm raises available torque for the same differential thrust, which helps the 35% motor-loss test.",
        apply: { params: { armLength: nextArm } },
      });
    }
  }

  const escTarget = realisticEscTauS(input.propDiameterM ?? 0.254);
  if (input.params.motorTau > escTarget + 0.005) {
    fixes.push({
      id: "reduce-lag",
      title: "Reduce ESC Lag τ_m",
      change: `Reduce ESC Lag τ_m: ${(input.params.motorTau * 1000).toFixed(0)} ms → ${(escTarget * 1000).toFixed(0)} ms`,
      why: "Shorter motor lag restores attitude-loop phase margin, but the target stays realistic for the installed prop diameter.",
      apply: { params: { motorTau: escTarget } },
    });
  }

  const scaled = autoScalePid(input.params);
  if (classification !== "Healthy Design" && gainsDiffer(input.gains, scaled)) {
    fixes.push({
      id: "autoscale-pid",
      title: "Auto-Scale PID for Current Airframe",
      change: "Auto-Scale PID for Current Airframe",
      why: "Rescales Kp/Ki/Kd from mass, inertia, arm length, and gravity so the cascade matches the current plant instead of the trainer defaults.",
      apply: { gains: scaled, autoScalePid: true },
    });
  }

  if (tests.some((test) => test.grade !== "pass") && fixes.length === 0) {
    fixes.push({
      id: "retune-heavy-gains",
      title: "Retune Controllers for Airframe Mass and Inertia",
      change: `Scale PID/LQR/MPC from mass ${input.params.mass.toFixed(2)} kg, inertia ${input.params.inertia.toFixed(4)} kg·m², arm ${input.params.armLength.toFixed(3)} m, and max thrust ${((input.params.maxThrustPerRotor * 2) / Math.max(2, input.rotorCount ?? 2)).toFixed(1)} N per motor`,
      why: `${failing.join(", ") || "The stress suite"} missed the trainer settle window. Heavy airframes need mass-conditioned altitude/attitude bandwidth rather than the 0.5 kg defaults.`,
      apply: { gains: scaled, autoScalePid: true },
    });
  }

  return fixes;
}

function thrustChangeLabel(
  currentPerMotor: number,
  nextPerMotor: number,
  currentPair: number,
  nextPair: number,
  rotorCount: number,
  twr: number,
  nextTwr: number,
): string {
  const perMotor = `Increase max thrust per motor: ${currentPerMotor.toFixed(1)} N → ${nextPerMotor.toFixed(1)} N`;
  const pairNote =
    rotorCount > 2
      ? ` (2D planar pair ${currentPair.toFixed(1)} N → ${nextPair.toFixed(1)} N across ${rotorCount} motors; raises Hover TWR ${twr.toFixed(2)}× → ${nextTwr.toFixed(2)}×)`
      : ` (raises Hover TWR ${twr.toFixed(2)}× → ${nextTwr.toFixed(2)}×)`;
  return `${perMotor}${pairNote}`;
}
