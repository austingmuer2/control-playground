import { autoScalePid } from "../advisor/pidScale";
import type { CadAnalysis } from "../cad/types";
import { DEFAULT_LQR_WEIGHTS } from "../control/lqr";
import { DEFAULT_MPC_WEIGHTS } from "../control/mpc";
import { DEFAULT_FAULTS } from "../sim/faults";
import type { QuadParams } from "../sim/types";
import type { AdvisorInput } from "../advisor/types";

export function cadToPlant(cad: CadAnalysis): QuadParams {
  const rotorCount = Math.max(2, cad.rotors.length || 4);
  const totalThrust = rotorCount * cad.propulsion.maxThrustPerMotorN;
  const arm =
    cad.rotors.length > 0
      ? cad.rotors.reduce((sum, rotor) => {
          const dx = rotor.position.x - cad.assembly.centroid.x;
          const dy = rotor.position.y - cad.assembly.centroid.y;
          return sum + Math.hypot(dx, dy);
        }, 0) / cad.rotors.length
      : 0.17;
  const ixx = Math.abs(cad.assembly.inertiaCg[0][0]);
  const iyy = Math.abs(cad.assembly.inertiaCg[1][1]);
  const inertia = Math.max(1e-5, 0.5 * (ixx + iyy) || cad.assembly.massKg * arm * arm * 0.3);
  return {
    mass: Math.max(0.05, cad.assembly.massKg),
    inertia,
    armLength: Math.max(0.05, arm),
    gravity: 9.81,
    maxThrustPerRotor: Math.max(0.5, totalThrust / 2),
    minThrustPerRotor: 0,
    linearDrag: 0.12 * Math.max(0.4, cad.assembly.massKg / 0.5),
    angularDrag: 0.008,
    maxTilt: (25 * Math.PI) / 180,
    motorTau: cad.propulsion.escTauS,
  };
}

export function advisorFromCad(cad: CadAnalysis): AdvisorInput {
  const params = cadToPlant(cad);
  return {
    params,
    gains: autoScalePid(params),
    lqr: { ...DEFAULT_LQR_WEIGHTS },
    mpc: { ...DEFAULT_MPC_WEIGHTS },
    faults: { ...DEFAULT_FAULTS },
  };
}
