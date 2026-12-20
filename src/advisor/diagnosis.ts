import { hoverTwr } from "../analysis/chokepoints";
import type { ArenaSnapshot } from "../sim/lockstep";

export function liveDiagnosis(snap: ArenaSnapshot): string {
  const twr = hoverTwr(snap.params, snap.faults);
  const agents = snap.agents;
  if (agents.length === 0) {
    return "No controller is active. Enable PID, LQR/LQI, or MPC to start the Arena.";
  }

  const saturating = agents.filter((agent) => agent.saturationFraction > 0.12 || agent.control.saturated);
  const crashed = agents.filter((agent) => agent.crashed || agent.diverged);
  const pid = agents.find((agent) => agent.id === "pid");
  const modelBased = agents.filter((agent) => agent.id !== "pid");
  const pidOvershoot = (pid?.metrics.overshootPct ?? 0) > 18;
  const modelClean = modelBased.length > 0 && modelBased.every((agent) => (agent.metrics.overshootPct ?? 0) < 18 && !agent.crashed && !agent.diverged);

  if (twr < 1.2 || (saturating.length === agents.length && twr < 1.6)) {
    return `Hardware limit: Hover TWR is ${twr.toFixed(2)}× and ${saturating.length === agents.length ? "all controllers are saturating motors" : "thrust margin is thin"} during recovery—increase thrust or cut mass.`;
  }
  if (crashed.length > 0 && twr < 1.6) {
    return `Hardware limit: ${crashed.map((a) => a.id.toUpperCase()).join("/")} lost the vehicle while Hover TWR is ${twr.toFixed(2)}×. Raise Max Rotor Thrust or reduce Mass before retuning.`;
  }
  if (twr >= 1.6 && pidOvershoot && modelClean) {
    return `Tuning limit: Airframe has healthy margin (TWR ${twr.toFixed(2)}×) and LQR/MPC are clean, while PID is overshooting—try Auto-Scale PID or raise Kd.`;
  }
  if (snap.faults.motorLoss > 0.05) {
    return `Fault active: ${Math.round(snap.faults.motorLoss * 100)}% ${snap.faults.motorSide} motor loss. Watch Saturation % and peak tilt; hardware margin is TWR ${twr.toFixed(2)}×.`;
  }
  if (snap.faults.batterySag > 0.05) {
    return `Fault active: battery sag has cut the thrust ceiling by ${Math.round(snap.faults.batterySag * 100)}%. Effective Hover TWR is ${twr.toFixed(2)}×.`;
  }
  if (saturating.length > 0) {
    return `Actuators are saturating on ${saturating.map((a) => a.id.toUpperCase()).join("/")}. If Hover TWR is healthy, reduce aggressiveness; otherwise treat this as a hardware limit.`;
  }
  return `Tracking: Hover TWR ${twr.toFixed(2)}× with no sustained saturation. Controllers are flying inside the current tilt and thrust limits.`;
}
