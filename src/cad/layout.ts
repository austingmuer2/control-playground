import type { AircraftLayout, CadPart, PartRole, RotorStation, Vec3 } from "./types";

const ROLE_PATTERNS: Array<{ role: PartRole; re: RegExp }> = [
  { role: "motor", re: /(^|[^a-z])(motor|rotor)\d*/i },
  { role: "prop", re: /(^|[^a-z])prop/i },
  { role: "wing", re: /wing/i },
  { role: "pusher", re: /pusher/i },
  { role: "tail", re: /tail|stabilizer|hstab|elevator|canard/i },
  { role: "flap", re: /flap/i },
  { role: "aileron", re: /aileron/i },
  { role: "battery", re: /batt/i },
  { role: "payload", re: /payload|cargo|gimbal|camera|sensor/i },
  { role: "leg", re: /(^|[^a-z])(leg|gear)/i },
  { role: "pod", re: /pod/i },
  { role: "body", re: /(body|frame|fuselage|chassis|airframe)/i },
];

export function classifyPartRole(name: string): PartRole {
  for (const entry of ROLE_PATTERNS) {
    if (entry.re.test(name)) return entry.role;
  }
  return "other";
}

export function detectLayout(parts: CadPart[]): { layout: AircraftLayout; evidence: string[] } {
  const evidence: string[] = [];
  const motors = parts.filter((part) => part.role === "motor");
  const props = parts.filter((part) => part.role === "prop");
  const rotorCount = motors.length || props.length;
  const hasWing = parts.some((part) => part.role === "wing");
  const hasPusher = parts.some((part) => part.role === "pusher");
  const hasTail = parts.some((part) => part.role === "tail");
  const names = parts.map((part) => part.name.toLowerCase()).join(" ");

  if (hasWing) evidence.push("wing surfaces detected");
  if (hasPusher) evidence.push("pusher propeller detected");
  if (hasTail) evidence.push("tail surfaces detected");
  evidence.push(`${rotorCount} lift rotor station(s) from ${motors.length ? "motor*" : "prop*"} names`);

  if (hasWing && hasPusher && rotorCount >= 4) {
    return { layout: "quadplane_vtol", evidence };
  }
  if (hasWing && !hasPusher && (hasTail || /tailsitter/.test(names) || rotorCount >= 2)) {
    return { layout: "tailsitter_vtol", evidence };
  }
  if (hasWing && rotorCount === 0) {
    return { layout: "fixed-wing", evidence: [...evidence, "wing without lift rotors treated as fixed-wing"] };
  }
  if (rotorCount >= 8) return { layout: "octorotor", evidence };
  if (rotorCount >= 6) return { layout: "hexrotor", evidence };
  if (rotorCount >= 4) return { layout: "quadrotor", evidence };
  if (rotorCount === 3) return { layout: "quadrotor", evidence: [...evidence, "tri-rotor treated as under-actuated quadrotor class"] };
  return { layout: rotorCount > 0 ? "quadrotor" : "unknown", evidence };
}

export function extractRotors(parts: CadPart[], assemblyCg: Vec3): RotorStation[] {
  const motors = parts.filter((part) => part.role === "motor");
  const source = motors.length > 0 ? motors : parts.filter((part) => part.role === "prop");
  const stations = source.map((part) => ({
    name: part.name,
    position: { ...part.centroid },
    angle: Math.atan2(part.centroid.y - assemblyCg.y, part.centroid.x - assemblyCg.x),
  }));
  stations.sort((a, b) => a.angle - b.angle);
  return stations.map((station, index) => ({
    name: station.name,
    position: station.position,
    spin: (index % 2 === 0 ? 1 : -1) as 1 | -1,
  }));
}
