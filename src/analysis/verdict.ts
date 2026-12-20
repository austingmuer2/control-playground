import { runDesignCheck } from "../advisor";
import { TARGET_TWR } from "../advisor/fixes";
import { realisticEscTauS } from "../advisor/scaleControllers";
import type { SuggestedFix } from "../advisor/types";
import { analyzeClearance, clearanceSeverity } from "../cad/clearance";
import { analyzeStability, evaluateBaySwap, marginGrade, recommendCgShift } from "../cad/stability";
import type { CadAnalysis, ClearanceReport, StabilityReport } from "../cad/types";
import { hoverTwr } from "./chokepoints";
import { advisorFromCad, cadToPlant } from "./airframe";
import { analyzeAllocation, type AllocationReport } from "./allocation";
import { sweepFailureEnvelope, type EnvelopeReport } from "./envelope";
import { analyzeVtol, wingLoadingSeverity, type VtolReport } from "./vtol";

export type VerdictGrade = "pass" | "warn" | "fail";

export interface RankedChokepoint {
  id: string;
  rank: number;
  severity: VerdictGrade;
  title: string;
  detail: string;
  metric: string;
}

export interface DesignVerdict {
  verdict: VerdictGrade;
  summary: string;
  layout: CadAnalysis["layout"];
  hoverTwr: number;
  allocation: AllocationReport;
  vtol: VtolReport;
  stability: StabilityReport | null;
  clearance: ClearanceReport | null;
  envelope: EnvelopeReport | null;
  stress: ReturnType<typeof runDesignCheck> | null;
  chokepoints: RankedChokepoint[];
  suggestions: Array<{ id: string; change: string; why: string }>;
  plant: ReturnType<typeof cadToPlant>;
}

export interface VerdictOptions {
  includeEnvelope?: boolean;
  includeStress?: boolean;
  envelopeIterations?: number;
}

export function buildVerdict(cad: CadAnalysis, options: VerdictOptions = {}): DesignVerdict {
  const plant = cadToPlant(cad);
  const allocation = analyzeAllocation(cad);
  const vtol = analyzeVtol(cad);
  const stability = cad.stability ?? analyzeStability(cad);
  const clearance = cad.clearance ?? analyzeClearance(cad);
  const twr = hoverTwr(plant);
  const includeStress = options.includeStress ?? true;
  const includeEnvelope = options.includeEnvelope ?? false;
  const stress = includeStress ? runDesignCheck(advisorFromCad(cad)) : null;
  const envelope = includeEnvelope
    ? sweepFailureEnvelope(plant, { iterations: options.envelopeIterations ?? 6, horizonS: 1.8 })
    : null;

  const chokepoints: RankedChokepoint[] = [];
  if (twr < 1.2) {
    chokepoints.push({
      id: "twr",
      rank: 0,
      severity: "fail",
      title: "Hover thrust-to-weight",
      detail: "The mapped plant cannot hold hover with a usable margin.",
      metric: `${twr.toFixed(2)}×`,
    });
  } else if (twr < 1.6) {
    chokepoints.push({
      id: "twr",
      rank: 0,
      severity: "warn",
      title: "Hover thrust-to-weight",
      detail: "Hover margin is thin once gusts or sag are applied.",
      metric: `${twr.toFixed(2)}×`,
    });
  }

  if (!allocation.hoverFeasible) {
    chokepoints.push({
      id: "hover-throttle",
      rank: 0,
      severity: "fail",
      title: "Hover throttle fraction",
      detail: "Commanded hover throttle exceeds 100% of available motor thrust.",
      metric: `${(allocation.hoverThrottle * 100).toFixed(0)}%`,
    });
  }

  if (cad.layout === "quadrotor" && !allocation.survivesSingleMotorOut) {
    chokepoints.push({
      id: "motor-out",
      rank: 0,
      severity: "warn",
      title: "Single-motor-out survivability",
      detail: "A quadrotor cannot re-trim hover after a complete motor loss; remaining rotors lose a lift quadrant.",
      metric: "quad: no 1-motor-out hover",
    });
  } else if ((cad.layout === "hexrotor" || cad.layout === "octorotor") && !allocation.survivesSingleMotorOut) {
    chokepoints.push({
      id: "motor-out",
      rank: 0,
      severity: "fail",
      title: "Single-motor-out survivability",
      detail: "Hex/octo layouts should still hover with positive roll/pitch authority after one motor loss.",
      metric: "failed 1-motor-out",
    });
  }

  if (vtol.applicable) {
    const wingGrade = wingLoadingSeverity(cad.assembly.massKg, vtol.wingLoadingNpm2, vtol.stallSpeedMs);
    if (wingGrade !== "pass") {
      chokepoints.push({
        id: "wing-loading",
        rank: 0,
        severity: wingGrade,
        title: "Wing loading",
        detail: "High wing loading raises stall speed and shrinks the transition corridor.",
        metric: `${vtol.wingLoadingNpm2.toFixed(1)} N/m² · Vstall ${vtol.stallSpeedMs.toFixed(1)} m/s`,
      });
    }
    if (vtol.layout === "quadplane_vtol" && (vtol.pusherThrustToWeight ?? 0) < 0.25) {
      const pusherTwr = vtol.pusherThrustToWeight ?? 0;
      chokepoints.push({
        id: "pusher",
        rank: 0,
        severity: pusherTwr < 0.15 ? "fail" : "warn",
        title: "Pusher thrust-to-weight",
        detail: "Quadplane transition needs spare pusher thrust above drag at Vstall.",
        metric: `${pusherTwr.toFixed(2)}`,
      });
    }
    if (vtol.tailsitterTipOverRisk === "high") {
      chokepoints.push({
        id: "tailsitter-wind",
        rank: 0,
        severity: "fail",
        title: "Tailsitter hover weathercocking",
        detail: "Crosswind moment in hover exceeds available rotor authority and risks tip-over.",
        metric: vtol.tailsitterTipOverRisk,
      });
    }
  }

  if (stability?.applicable) {
    const loadedGrade = marginGrade(stability.loadedStaticMarginPct);
    const emptyGrade = marginGrade(stability.emptyStaticMarginPct);
    const worstMargin = Math.min(stability.loadedStaticMarginPct, stability.emptyStaticMarginPct);
    const worstGrade = loadedGrade === "fail" || emptyGrade === "fail" ? "fail" : loadedGrade === "warn" || emptyGrade === "warn" ? "warn" : "pass";
    if (worstGrade !== "pass") {
      chokepoints.push({
        id: "static-margin",
        rank: 0,
        severity: worstGrade,
        title: "Static pitch stability margin",
        detail:
          worstMargin <= 0
            ? "Loaded or empty CG is at or behind the neutral point (pitch-unstable)."
            : worstMargin < 5
              ? "Static margin is below 5% MAC (marginal)."
              : "Static margin is above 35% MAC (excessively nose-heavy).",
        metric: `loaded ${stability.loadedStaticMarginPct.toFixed(1)}% MAC · empty ${stability.emptyStaticMarginPct.toFixed(1)}% MAC`,
      });
    }
  }

  const clearGrade = clearance ? clearanceSeverity(clearance) : null;
  if (clearGrade && clearGrade !== "pass") {
    chokepoints.push({
      id: "prop-clearance",
      rank: 0,
      severity: clearGrade,
      title: "Propeller clearance",
      detail:
        (clearance?.minPropAirframeClearanceM ?? 1) <= 0
          ? "A lift prop disc intersects nearby airframe structure."
          : (clearance?.pusherGroundClearanceM ?? 1) < 0.05
            ? "Pusher ground clearance is below 5 cm."
            : "Prop-to-airframe or pusher ground clearance is tight.",
      metric: `prop ${clearance?.minPropAirframeClearanceM?.toFixed(3) ?? "n/a"} m · pusher ground ${clearance?.pusherGroundClearanceM?.toFixed(3) ?? "n/a"} m`,
    });
  }

  if (cad.assembly.uniformDensity) {
    chokepoints.push({
      id: "uniform-density",
      rank: 0,
      severity: "warn",
      title: "Uniform-density mass model",
      detail: "STEP geometry has no component weights; mass was scaled uniformly from volume.",
      metric: `${cad.assembly.massKg.toFixed(2)} kg`,
    });
  }

  if (stress && stress.passingTests === 0) {
    chokepoints.push({
      id: "stress",
      rank: 0,
      severity: "fail",
      title: "Headless stress suite",
      detail: "The 4-test Design Check passed none of the stress cases.",
      metric: "0/4",
    });
  } else if (stress && (stress.classification === "Hardware Choke Point" || stress.passingTests < 4)) {
    chokepoints.push({
      id: "stress",
      rank: 0,
      severity: stress.classification === "Hardware Choke Point" ? "fail" : "warn",
      title: "Headless stress suite",
      detail: stress.classification,
      metric: `${stress.passingTests}/4`,
    });
  }

  chokepoints.sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
  chokepoints.forEach((item, index) => {
    item.rank = index + 1;
  });

  const suggestions = quantifySuggestions(
    cad,
    plant,
    twr,
    allocation,
    vtol,
    stability,
    clearance,
    stress?.fixes ?? [],
    Boolean(stress && stress.passingTests < 4),
  );
  const worst = chokepoints.some((item) => item.severity === "fail")
    ? "fail"
    : chokepoints.some((item) => item.severity === "warn")
      ? "warn"
      : "pass";

  return {
    verdict: worst,
    summary:
      worst === "pass"
        ? `${cad.layout} clears hover, allocation, and stress checks.`
        : `${cad.layout} verdict ${worst}: ${chokepoints[0]?.title ?? "see ranked chokepoints"}.`,
    layout: cad.layout,
    hoverTwr: twr,
    allocation,
    vtol,
    stability,
    clearance,
    envelope,
    stress,
    chokepoints,
    suggestions,
    plant,
  };
}

function quantifySuggestions(
  cad: CadAnalysis,
  plant: ReturnType<typeof cadToPlant>,
  twr: number,
  allocation: AllocationReport,
  vtol: VtolReport,
  stability: StabilityReport | null,
  clearance: ClearanceReport | null,
  fixes: SuggestedFix[],
  stressFailed: boolean,
): Array<{ id: string; change: string; why: string }> {
  const out: Array<{ id: string; change: string; why: string }> = [];
  if (stability?.applicable) {
    const shift = recommendCgShift(stability);
    if (shift) {
      out.push({
        id: "shift-cg",
        change: `Shift CG by Δx = ${shift.deltaXCm.toFixed(1)} cm along the longitudinal axis (target static margin ${shift.targetMarginPct}% MAC)`,
        why: `${shift.reason} Loaded SM ${stability.loadedStaticMarginPct.toFixed(1)}% MAC, empty SM ${stability.emptyStaticMarginPct.toFixed(1)}% MAC, NP ${stability.neutralPointMacPct.toFixed(1)}% MAC.`,
      });
    }
    const swap = evaluateBaySwap(cad, stability);
    if (swap.possible && swap.fixesMargin) {
      out.push({
        id: "swap-battery-payload",
        change: `Swap battery and payload bays: ${swap.detail}`,
        why: "Exchanging the battery and payload X stations restores loaded/empty static margin without changing total mass.",
      });
    }
  }
  if (clearance?.applicable && clearanceSeverity(clearance) !== "pass") {
    if (clearance.maxSafePropDiameterM !== null && clearance.maxSafePropDiameterM + 1e-4 < cad.propulsion.propDiameterM) {
      out.push({
        id: "shrink-prop",
        change: `Reduce lift prop diameter: ${cad.propulsion.propDiameterM.toFixed(3)} m → ${Math.max(0.05, clearance.maxSafePropDiameterM - 0.03).toFixed(3)} m (max safe ${clearance.maxSafePropDiameterM.toFixed(3)} m before airframe contact)`,
        why: "Prop-to-airframe clearance is at or below the 3 cm warning band.",
      });
    }
    if (clearance.pusherGroundClearanceM !== null && clearance.pusherGroundClearanceM < 0.12) {
      const need = 0.12 - clearance.pusherGroundClearanceM;
      out.push({
        id: "raise-pusher",
        change: `Raise the pusher or lengthen landing gear by ${ (need * 100).toFixed(1)} cm to restore ≥ 12 cm pusher ground clearance (currently ${(clearance.pusherGroundClearanceM * 100).toFixed(1)} cm)`,
        why: "Pusher discs need ground clearance for taxi, takeoff rotation, and uneven terrain.",
      });
    }
  }
  if (twr < TARGET_TWR) {
    const needed = (TARGET_TWR * cad.assembly.massKg * 9.81) / Math.max(1, allocation.rotorCount);
    const next = Math.max(cad.propulsion.maxThrustPerMotorN, Math.ceil(needed * 10) / 10);
    if (next > cad.propulsion.maxThrustPerMotorN + 0.05) {
      out.push({
        id: "raise-motor-thrust",
        change: `Increase max thrust per motor: ${cad.propulsion.maxThrustPerMotorN.toFixed(1)} N → ${next.toFixed(1)} N (target hover TWR 2.00× from ${twr.toFixed(2)}×)`,
        why: "Spare hover thrust is the first-order fix for gust, sag, and climb recovery.",
      });
    }
  }
  if (cad.layout === "quadrotor") {
    out.push({
      id: "upgrade-hex",
      change: "If motor-out survival is required, move from 4 to 6 rotors and keep hover throttle ≤ 65%.",
      why: "A hex can still span the CG after one motor loss; a quad cannot.",
    });
  }
  if (vtol.applicable && wingLoadingSeverity(cad.assembly.massKg, vtol.wingLoadingNpm2, vtol.stallSpeedMs) !== "pass") {
    const targetLoading = cad.assembly.massKg >= 10 ? 180 : 90;
    const targetArea = (cad.assembly.massKg * 9.81) / targetLoading;
    out.push({
      id: "grow-wing",
      change: `Increase wing planform area: ${vtol.wingAreaM2.toFixed(3)} m² → ${targetArea.toFixed(3)} m² (target wing loading ${targetLoading} N/m²)`,
      why: "Lower wing loading cuts Vstall and widens the VTOL transition corridor.",
    });
  }
  if (vtol.layout === "quadplane_vtol" && (vtol.pusherThrustToWeight ?? 0) < 0.25) {
    const weight = cad.assembly.massKg * 9.81;
    const next = Math.max(cad.propulsion.pusherMaxThrustN, Math.ceil(0.3 * weight * 10) / 10);
    out.push({
      id: "raise-pusher-thrust",
      change: `Increase pusher max thrust: ${cad.propulsion.pusherMaxThrustN.toFixed(1)} N → ${next.toFixed(1)} N (target pusher T/W 0.30 from ${(vtol.pusherThrustToWeight ?? 0).toFixed(2)})`,
      why: "Quadplane transition needs pusher T/W of at least 0.30 so cruise can clear stall and drag.",
    });
  }
  const escTarget = realisticEscTauS(cad.propulsion.propDiameterM);
  if (plant.motorTau > escTarget + 0.005) {
    out.push({
      id: "reduce-lag",
      change: `Reduce ESC Lag τ_m: ${(plant.motorTau * 1000).toFixed(0)} ms → ${(escTarget * 1000).toFixed(0)} ms`,
      why: "Shorter motor lag restores attitude-loop phase margin, using a prop-diameter-realistic spool target.",
    });
  }
  for (const fix of fixes) {
    out.push({ id: fix.id, change: fix.change, why: fix.why });
  }
  const seen = new Set<string>();
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const key = out[i]!.id === "faster-esc" ? "reduce-lag" : out[i]!.id;
    if (seen.has(key)) out.splice(i, 1);
    else seen.add(key);
  }
  if (stressFailed && out.length === 0) {
    out.push({
      id: "retune-controllers",
      change: `Retune PID/LQR/MPC for mass ${plant.mass.toFixed(2)} kg, inertia ${plant.inertia.toFixed(4)} kg·m², arm ${plant.armLength.toFixed(3)} m`,
      why: "The stress suite failed, so the advisor must return at least one quantified controller or hardware change.",
    });
  }
  return out;
}

function severityRank(grade: VerdictGrade): number {
  if (grade === "fail") return 3;
  if (grade === "warn") return 2;
  return 1;
}
