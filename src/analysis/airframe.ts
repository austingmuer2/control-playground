import { scaleFlightControllers } from "../advisor/scaleControllers";
import type { CadAnalysis } from "../cad/types";
import { DEFAULT_FAULTS } from "../sim/faults";
import { DEFAULT_PARAMS } from "../sim/params";
import type { QuadParams } from "../sim/types";
import type { AdvisorInput } from "../advisor/types";
import { applyHoverAero, hoverAeroFromCad } from "./hoverAero";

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
  const massScale = Math.max(0.4, cad.assembly.massKg / DEFAULT_PARAMS.mass);
  const inertiaScale = Math.max(0.4, inertia / DEFAULT_PARAMS.inertia);
  return applyHoverAero(
    {
      mass: Math.max(0.05, cad.assembly.massKg),
      inertia,
      armLength: Math.max(0.05, arm),
      gravity: 9.81,
      maxThrustPerRotor: Math.max(0.5, totalThrust / 2),
      minThrustPerRotor: 0,
      linearDrag: DEFAULT_PARAMS.linearDrag * Math.sqrt(massScale),
      angularDrag: DEFAULT_PARAMS.angularDrag * Math.sqrt(inertiaScale),
      maxTilt: (25 * Math.PI) / 180,
      motorTau: cad.propulsion.escTauS,
    },
    hoverAeroFromCad(cad),
  );
}

export function advisorFromCad(cad: CadAnalysis): AdvisorInput {
  const params = cadToPlant(cad);
  const scaled = scaleFlightControllers(params);
  return {
    params,
    gains: scaled.gains,
    lqr: scaled.lqr,
    mpc: scaled.mpc,
    faults: { ...DEFAULT_FAULTS },
    propDiameterM: cad.propulsion.propDiameterM,
    massFloorKg: knownMassFloorKg(cad),
    rotorCount: Math.max(2, cad.rotors.length || 4),
  };
}

export function advisorFromParams(params: QuadParams): AdvisorInput {
  const scaled = scaleFlightControllers(params);
  return {
    params,
    gains: scaled.gains,
    lqr: scaled.lqr,
    mpc: scaled.mpc,
    faults: { ...DEFAULT_FAULTS },
  };
}

function knownMassFloorKg(cad: CadAnalysis): number | undefined {
  const known = cad.parts
    .filter((part) => part.role === "battery" || part.role === "payload")
    .reduce((sum, part) => sum + part.massKg, 0);
  if (known <= 0) return undefined;
  return Math.max(known * 1.35, cad.assembly.massKg * 0.5);
}
