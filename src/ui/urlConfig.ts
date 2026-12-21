import { cloneGains, DEFAULT_GAINS, type CascadeGains } from "../control/gains";
import { DEFAULT_LQR_WEIGHTS, type LqrWeights } from "../control/lqr";
import { DEFAULT_MPC_WEIGHTS, type MpcWeights } from "../control/mpc";
import type { ControllerId } from "../control/types";
import { cloneFaults, DEFAULT_FAULTS, type FaultConfig, type MotorSide } from "../sim/faults";
import { cloneParams, DEFAULT_PARAMS } from "../sim/params";
import type { QuadParams } from "../sim/types";
import { VEHICLE_PRESET_IDS, type VehiclePresetId } from "../sim/vehicles";
import { SCENARIO_IDS, type ScenarioId } from "../sim/scenarios";

export const CONFIG_VERSION = 2;

export interface PlaygroundConfig {
  version: number;
  mode: "solo" | "arena" | "replay";
  verdict?: string;
  layout?: string;
  summary?: string;
  twr?: number;
  cg?: string;
  worst?: string;
  solo: ControllerId;
  enabled: Record<ControllerId, boolean>;
  vehicle: VehiclePresetId | "custom";
  params: QuadParams;
  gains: CascadeGains;
  lqr: LqrWeights;
  mpc: MpcWeights;
  faults: FaultConfig;
  scenario: ScenarioId;
}

export function defaultConfig(): PlaygroundConfig {
  return {
    version: CONFIG_VERSION,
    mode: "arena",
    solo: "pid",
    enabled: { pid: true, lqr: true, mpc: true },
    vehicle: "trainer",
    params: cloneParams(DEFAULT_PARAMS),
    gains: cloneGains(DEFAULT_GAINS),
    lqr: { ...DEFAULT_LQR_WEIGHTS },
    mpc: { ...DEFAULT_MPC_WEIGHTS },
    faults: cloneFaults(DEFAULT_FAULTS),
    scenario: "free",
  };
}

function num(value: string | null, fallback: number): number {
  if (value === null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function flag(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  return value === "1" || value === "true";
}

export function serializeConfig(config: PlaygroundConfig): string {
  const p = new URLSearchParams();
  p.set("v", String(CONFIG_VERSION));
  p.set("mode", config.mode);
  p.set("solo", config.solo);
  p.set("pid", config.enabled.pid ? "1" : "0");
  p.set("lqr", config.enabled.lqr ? "1" : "0");
  p.set("mpc", config.enabled.mpc ? "1" : "0");
  p.set("veh", config.vehicle);
  p.set("m", config.params.mass.toFixed(4));
  p.set("L", config.params.armLength.toFixed(4));
  p.set("I", config.params.inertia.toFixed(6));
  p.set("Tmax", config.params.maxThrustPerRotor.toFixed(3));
  p.set("tm", config.params.motorTau.toFixed(4));
  p.set("tilt", ((config.params.maxTilt * 180) / Math.PI).toFixed(2));
  const g = config.gains;
  p.set("xkp", g.x.kp.toFixed(4));
  p.set("xki", g.x.ki.toFixed(4));
  p.set("xkd", g.x.kd.toFixed(4));
  p.set("zkp", g.z.kp.toFixed(4));
  p.set("zki", g.z.ki.toFixed(4));
  p.set("zkd", g.z.kd.toFixed(4));
  p.set("tkp", g.theta.kp.toFixed(4));
  p.set("tki", g.theta.ki.toFixed(4));
  p.set("tkd", g.theta.kd.toFixed(4));
  p.set("lq", config.lqr.qScale.toFixed(3));
  p.set("lr", config.lqr.rScale.toFixed(3));
  p.set("lqi", config.lqr.qiScale.toFixed(3));
  p.set("mq", config.mpc.qScale.toFixed(3));
  p.set("mr", config.mpc.rScale.toFixed(3));
  p.set("mh", String(config.mpc.horizon));
  p.set("side", config.faults.motorSide);
  p.set("mloss", config.faults.motorLoss.toFixed(3));
  p.set("mlag", config.faults.motorLag ? "1" : "0");
  p.set("sag", config.faults.batterySag.toFixed(3));
  p.set("slag", String(Math.round(config.faults.sensorLagMs)));
  p.set("noise", config.faults.imuNoise.toFixed(4));
  p.set("est", config.faults.useEstimator ? "1" : "0");
  p.set("gps", config.faults.gpsDropout ? "1" : "0");
  p.set("gpsT", config.faults.gpsDropoutSeconds.toFixed(2));
  p.set("scn", config.scenario);
  if (config.verdict) p.set("verdict", config.verdict);
  if (config.layout) p.set("layout", config.layout);
  if (config.summary) p.set("summary", config.summary);
  if (config.twr !== undefined) p.set("twr", config.twr.toFixed(3));
  if (config.cg) p.set("cg", config.cg);
  if (config.worst) p.set("worst", config.worst);
  return p.toString();
}

export function parseConfig(search: string): PlaygroundConfig {
  const raw = search.startsWith("?") || search.startsWith("#") ? search.slice(1) : search;
  const p = new URLSearchParams(raw);
  const cfg = defaultConfig();
  if (![...p.keys()].length) {
    return cfg;
  }
  const mode = p.get("mode");
  if (mode === "solo" || mode === "arena" || mode === "replay") cfg.mode = mode;
  const verdict = p.get("verdict");
  if (verdict) cfg.verdict = verdict;
  const layout = p.get("layout");
  if (layout) cfg.layout = layout;
  const summary = p.get("summary");
  if (summary) cfg.summary = summary;
  const twr = p.get("twr");
  if (twr) {
    const parsedTwr = Number(twr);
    if (Number.isFinite(parsedTwr)) cfg.twr = parsedTwr;
  }
  const cg = p.get("cg");
  if (cg) cfg.cg = cg;
  const worst = p.get("worst");
  if (worst) cfg.worst = worst;
  const solo = p.get("solo");
  if (solo === "pid" || solo === "lqr" || solo === "mpc") cfg.solo = solo;
  cfg.enabled.pid = flag(p.get("pid"), cfg.enabled.pid);
  cfg.enabled.lqr = flag(p.get("lqr"), cfg.enabled.lqr);
  cfg.enabled.mpc = flag(p.get("mpc"), cfg.enabled.mpc);
  const veh = p.get("veh");
  if (veh === "custom" || (veh && VEHICLE_PRESET_IDS.includes(veh as VehiclePresetId))) {
    cfg.vehicle = veh as VehiclePresetId | "custom";
  }
  cfg.params.mass = num(p.get("m"), cfg.params.mass);
  cfg.params.armLength = num(p.get("L"), cfg.params.armLength);
  cfg.params.inertia = num(p.get("I"), cfg.params.inertia);
  cfg.params.maxThrustPerRotor = num(p.get("Tmax"), cfg.params.maxThrustPerRotor);
  cfg.params.motorTau = num(p.get("tm"), cfg.params.motorTau);
  const tiltDeg = num(p.get("tilt"), (cfg.params.maxTilt * 180) / Math.PI);
  cfg.params.maxTilt = (tiltDeg * Math.PI) / 180;
  cfg.gains.x.kp = num(p.get("xkp"), cfg.gains.x.kp);
  cfg.gains.x.ki = num(p.get("xki"), cfg.gains.x.ki);
  cfg.gains.x.kd = num(p.get("xkd"), cfg.gains.x.kd);
  cfg.gains.z.kp = num(p.get("zkp"), cfg.gains.z.kp);
  cfg.gains.z.ki = num(p.get("zki"), cfg.gains.z.ki);
  cfg.gains.z.kd = num(p.get("zkd"), cfg.gains.z.kd);
  cfg.gains.theta.kp = num(p.get("tkp"), cfg.gains.theta.kp);
  cfg.gains.theta.ki = num(p.get("tki"), cfg.gains.theta.ki);
  cfg.gains.theta.kd = num(p.get("tkd"), cfg.gains.theta.kd);
  cfg.lqr.qScale = num(p.get("lq"), cfg.lqr.qScale);
  cfg.lqr.rScale = num(p.get("lr"), cfg.lqr.rScale);
  cfg.lqr.qiScale = num(p.get("lqi"), cfg.lqr.qiScale);
  cfg.mpc.qScale = num(p.get("mq"), cfg.mpc.qScale);
  cfg.mpc.rScale = num(p.get("mr"), cfg.mpc.rScale);
  cfg.mpc.horizon = Math.round(num(p.get("mh"), cfg.mpc.horizon));
  const side = p.get("side");
  if (side === "left" || side === "right" || side === "none") {
    cfg.faults.motorSide = side as MotorSide;
  }
  cfg.faults.motorLoss = num(p.get("mloss"), cfg.faults.motorLoss);
  cfg.faults.motorLag = flag(p.get("mlag"), cfg.faults.motorLag);
  cfg.faults.batterySag = num(p.get("sag"), cfg.faults.batterySag);
  cfg.faults.sensorLagMs = num(p.get("slag"), cfg.faults.sensorLagMs);
  cfg.faults.imuNoise = num(p.get("noise"), cfg.faults.imuNoise);
  cfg.faults.useEstimator = flag(p.get("est"), cfg.faults.useEstimator);
  cfg.faults.gpsDropout = flag(p.get("gps"), cfg.faults.gpsDropout);
  cfg.faults.gpsDropoutSeconds = num(p.get("gpsT"), cfg.faults.gpsDropoutSeconds);
  const scn = p.get("scn");
  if (scn && SCENARIO_IDS.includes(scn as ScenarioId)) {
    cfg.scenario = scn as ScenarioId;
  }
  return cfg;
}

export function configToQuery(config: PlaygroundConfig): string {
  return `?${serializeConfig(config)}`;
}

export function roundTrip(config: PlaygroundConfig): PlaygroundConfig {
  return parseConfig(serializeConfig(config));
}
