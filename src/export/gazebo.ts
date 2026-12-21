import type { NormalizedDesign } from "./types";
import { BASELINE_LABEL } from "./types";
import { formatSi } from "./units";

export function buildGazeboSdf(design: NormalizedDesign): string {
  const inertia = design.inertiaFlu;
  const cg = design.cgFlu;
  const lines = [
    `<?xml version="1.0" ?>`,
    `<!-- REVIEW BEFORE FLIGHT -->`,
    `<!-- control-playground Gazebo SDF inertial/propulsion snippet -->`,
    `<!-- ${BASELINE_LABEL} — not a flight-ready model -->`,
    `<!-- source: ${escapeXmlComment(design.source)} -->`,
    `<!-- units: mass kg, length m, inertia kg*m^2 (SI) -->`,
    `<!-- coordinate frames: body FLU (x forward, y left, z up); world ENU -->`,
    `<!-- ArduPilot FRD/NED uses flipped Y and Z relative to this FLU snippet -->`,
    `<!-- SDF products of inertia use the tensor off-diagonal convention Ixy = -∫xy dm -->`,
    `<sdf version="1.9">`,
    `  <model name="control_playground_handoff">`,
    `    <link name="base_link">`,
    `      <inertial>`,
    `        <mass>${formatSi(design.massKg)}</mass>`,
    `        <pose>${pose(cg)}</pose>`,
    `        <inertia>`,
    `          <ixx>${formatSi(inertia[0][0])}</ixx>`,
    `          <iyy>${formatSi(inertia[1][1])}</iyy>`,
    `          <izz>${formatSi(inertia[2][2])}</izz>`,
    `          <ixy>${formatSi(inertia[0][1])}</ixy>`,
    `          <ixz>${formatSi(inertia[0][2])}</ixz>`,
    `          <iyz>${formatSi(inertia[1][2])}</iyz>`,
    `        </inertia>`,
    `      </inertial>`,
    `    </link>`,
  ];

  for (const rotor of design.rotorsFlu) {
    const direction = rotor.spin === 1 ? "ccw" : "cw";
    lines.push(`    <link name="${escapeXml(rotor.name)}">`);
    lines.push(`      <!-- rotor mount FLU; spin ${rotor.spin} (${escapeXmlComment(direction)} about +Z) -->`);
    lines.push(`      <pose>${pose(rotor.position)}</pose>`);
    lines.push(`    </link>`);
  }

  lines.push(`  </model>`);
  lines.push(`</sdf>`);
  lines.push(``);
  return lines.join("\n");
}

function pose(point: { x: number; y: number; z: number }): string {
  return `${formatSi(point.x)} ${formatSi(point.y)} ${formatSi(point.z)} 0 0 0`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}

/** XML comments cannot contain `--` or end with `-`. */
export function escapeXmlComment(value: string): string {
  let next = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  while (next.includes("--")) next = next.replace(/--/g, "- -");
  if (next.endsWith("-")) next = `${next} `;
  return next;
}
