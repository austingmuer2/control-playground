import { hoverTwr } from "../analysis/chokepoints";
import type { ControllerId } from "../control/types";
import type { ArenaSnapshot } from "../sim/lockstep";

export interface FlightStatusAgent {
  id: ControllerId;
  visible?: boolean;
  crashed: boolean;
  diverged: boolean;
  saturationFraction: number;
  peakTiltDeg: number | null;
  settled: boolean;
}

export interface FlightStatusInput {
  agents: FlightStatusAgent[];
  hoverTwr: number;
  motorTauS?: number;
  motorLag?: boolean;
}

const LABELS: Record<ControllerId, string> = {
  pid: "PID",
  lqr: "LQR",
  mpc: "MPC",
};

export function flightStatusFromSnapshot(snap: ArenaSnapshot): string {
  return formatFlightStatus({
    agents: snap.agents.map((agent) => ({
      id: agent.id,
      visible: agent.visible,
      crashed: agent.crashed,
      diverged: agent.diverged,
      saturationFraction: agent.saturationFraction,
      peakTiltDeg: agent.metrics.peakTiltDeg,
      settled: agent.metrics.settled,
    })),
    hoverTwr: hoverTwr(snap.params, snap.faults),
    motorTauS: snap.params.motorTau,
    motorLag: snap.faults.motorLag,
  });
}

export function formatFlightStatus(input: FlightStatusInput): string {
  const agents = input.agents.filter((agent) => agent.visible !== false);
  if (agents.length === 0) {
    return "No controller is active. Enable PID, LQR, or MPC to fly the arena.";
  }

  const crashed = agents.filter((agent) => agent.crashed);
  const diverged = agents.filter((agent) => agent.diverged && !agent.crashed);
  const failed = [...crashed, ...diverged];
  const survived = agents.filter((agent) => !agent.crashed && !agent.diverged);
  if (failed.length > 0) {
    const cause = crashCause(failed, input);
    const outcome = failureOutcome(crashed, diverged);
    const survivorText =
      survived.length === 0
        ? "no controller recovered"
        : `${joinNames(survived.map((agent) => agent.id))} recovered`;
    return `${outcome} ${cause}; ${survivorText}.`;
  }

  if (agents.every((agent) => agent.settled)) {
    const count = agents.length;
    return count === 1
      ? `${LABELS[agents[0]!.id]} settled cleanly at waypoint`
      : `All ${count} controllers settled cleanly at waypoint`;
  }

  return `${joinNames(agents.map((agent) => agent.id))} ${agents.length === 1 ? "is" : "are"} tracking the waypoint (Hover TWR ${input.hoverTwr.toFixed(2)}×).`;
}

function failureOutcome(crashed: FlightStatusAgent[], diverged: FlightStatusAgent[]): string {
  const parts: string[] = [];
  if (crashed.length > 0) {
    parts.push(`${joinNames(crashed.map((agent) => agent.id))} crashed`);
  }
  if (diverged.length > 0) {
    parts.push(`${joinNames(diverged.map((agent) => agent.id))} diverged`);
  }
  return parts.join(" and ");
}

function crashCause(failed: FlightStatusAgent[], input: FlightStatusInput): string {
  const peakSat = Math.max(...failed.map((agent) => agent.saturationFraction));
  const peakTilt = Math.max(...failed.map((agent) => agent.peakTiltDeg ?? 0));
  const twr = input.hoverTwr;
  const laggy = (input.motorTauS ?? 0) > 0.05 || Boolean(input.motorLag);

  if (peakSat >= 0.85) {
    const satPct = Math.round(peakSat * 100);
    const margin =
      twr < 1.6
        ? ` (Hover TWR ${twr.toFixed(2)}× leaves too little climb/recovery margin)`
        : ` (Hover TWR ${twr.toFixed(2)}×)`;
    return `after hitting ${satPct}% motor saturation${margin}`;
  }
  if (peakTilt >= 55) {
    return laggy
      ? `from excessive tilt / ESC lag (peak tilt ${peakTilt.toFixed(0)}°)`
      : `from excessive tilt (peak tilt ${peakTilt.toFixed(0)}°)`;
  }
  if (twr < 1.6) {
    return `after losing altitude with Hover TWR ${twr.toFixed(2)}×`;
  }
  if (laggy) {
    return `from excessive tilt / ESC lag`;
  }
  if (failed.some((agent) => agent.crashed)) {
    return "after hitting the ground";
  }
  return "after leaving the recoverable flight envelope";
}

function joinNames(ids: ControllerId[]): string {
  const names = ids.map((id) => LABELS[id]);
  if (names.length <= 1) return names[0] ?? "Controller";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}
