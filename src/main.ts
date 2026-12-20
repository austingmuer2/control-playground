import "./style.css";
import { autoScalePid, runDesignCheck } from "./advisor";
import { flightStatusFromSnapshot } from "./advisor/flightStatus";
import type { SuggestedFix } from "./advisor/types";
import { computeChokepoints } from "./analysis/chokepoints";
import { cloneGains, DEFAULT_GAINS } from "./control/gains";
import type { ControllerId } from "./control/types";
import { ArenaRenderer } from "./render/arena";
import { PlotBuffer, PlotRenderer } from "./render/plots";
import { cloneFaults } from "./sim/faults";
import { LockstepArena } from "./sim/lockstep";
import { cloneParams, PHYSICS_DT } from "./sim/params";
import { SCENARIOS, scenarioParams, type ScenarioId } from "./sim/scenarios";
import { cloneVehicleParams, type VehiclePresetId } from "./sim/vehicles";
import { ControlPanel, type ArenaMode, type SpeedMultiplier } from "./ui/controls";
import { degToRad } from "./ui/format";
import { configToQuery, defaultConfig, parseConfig, type PlaygroundConfig } from "./ui/urlConfig";

function requireCanvas(id: string): HTMLCanvasElement {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLCanvasElement)) {
    throw new Error(`Missing canvas #${id}`);
  }
  return el;
}

function requireElement(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing element #${id}`);
  }
  return el;
}

const loaded = parseConfig(window.location.search || window.location.hash);
const arenaSim = new LockstepArena({
  params: loaded.params,
  controllers: enabledList(loaded),
});
applyConfig(loaded);

const arena = new ArenaRenderer(requireCanvas("arena"));
const plots = new PlotRenderer(requireCanvas("plots"));
const plotBuffer = new PlotBuffer();
const uiRoot = requireElement("app");

let paused = false;
let speed: SpeedMultiplier = 1;
let accumulator = 0;
let lastFrame = performance.now();
let mode: ArenaMode = loaded.mode === "solo" ? "solo" : "arena";
let config: PlaygroundConfig = loaded;
const history: PlaygroundConfig[] = [];
let lastScore: string | null = null;

function snapshotConfig(): PlaygroundConfig {
  return {
    ...config,
    params: cloneParams(config.params),
    gains: cloneGains(config.gains),
    lqr: { ...config.lqr },
    mpc: { ...config.mpc },
    faults: cloneFaults(config.faults),
    enabled: { ...config.enabled },
  };
}

function pushHistory(): void {
  history.push(snapshotConfig());
  panel.setUndoEnabled(true);
}

function advisorInput() {
  return {
    params: config.params,
    gains: config.gains,
    lqr: config.lqr,
    mpc: config.mpc,
    faults: config.faults,
  };
}

function applyAdvisorPatch(fix: SuggestedFix): void {
  pushHistory();
  if (fix.apply.params) {
    config.params = { ...config.params, ...fix.apply.params };
    config.vehicle = "custom";
    arenaSim.setVehicleParams(config.params);
    panel.setVehicle(config.params);
  }
  if (fix.apply.autoScalePid || fix.apply.gains) {
    config.gains = fix.apply.gains ?? autoScalePid(config.params);
    arenaSim.setGains(config.gains);
    panel.setGains(config.gains);
  }
  arenaSim.resetEpisode();
  applyConfig(config);
  arena.resetTrail();
  plotBuffer.clear();
  accumulator = 0;
  syncUrl();
}

function runCheck(deltaPrefix?: string): void {
  const before = lastScore;
  const report = runDesignCheck(advisorInput());
  const score = `${report.passingTests}/4 Passing`;
  lastScore = score;
  const delta = deltaPrefix && before ? `${before} → ${score}` : undefined;
  panel.renderDesignCheck(report, delta);
}

function enabledList(cfg: PlaygroundConfig): ControllerId[] {
  if (cfg.mode === "solo") return [cfg.solo];
  return (["pid", "lqr", "mpc"] as const).filter((id) => cfg.enabled[id]);
}

function applyConfig(cfg: PlaygroundConfig): void {
  arenaSim.setVehicleParams(cfg.params);
  arenaSim.setGains(cfg.gains);
  arenaSim.setLqrWeights(cfg.lqr);
  arenaSim.setMpcWeights(cfg.mpc);
  arenaSim.setFaults(cfg.faults);
  (["pid", "lqr", "mpc"] as const).forEach((id) => {
    const on = cfg.mode === "solo" ? id === cfg.solo : cfg.enabled[id];
    arenaSim.setEnabled(id, on);
  });
  const scenario = SCENARIOS[cfg.scenario];
  arenaSim.setSteadyWind(scenario.steadyWind?.fx ?? 0, scenario.steadyWind?.fz ?? 0);
  arenaSim.setTurbulence(scenario.turbulence ?? 0);
  arenaSim.setStorm(Boolean(scenario.storm));
  if (scenario.target) {
    arenaSim.setTarget(scenario.target.x, scenario.target.z);
  }
}

function syncUrl(): void {
  const query = configToQuery(config);
  window.history.replaceState(null, "", query);
}

const panel = new ControlPanel(uiRoot, {
  onGainsChange: (gains) => {
    arenaSim.setGains(gains);
    config.gains = gains;
    syncUrl();
  },
  onResetGains: () => {
    arenaSim.setGains(DEFAULT_GAINS);
    config.gains = { ...DEFAULT_GAINS, x: { ...DEFAULT_GAINS.x }, z: { ...DEFAULT_GAINS.z }, theta: { ...DEFAULT_GAINS.theta } };
    panel.setGains(DEFAULT_GAINS);
    syncUrl();
  },
  onGust: (strength, directionDeg) => {
    arenaSim.triggerGust(strength, degToRad(directionDeg));
  },
  onPauseToggle: () => {
    paused = !paused;
    panel.setPaused(paused);
  },
  onResetState: () => {
    arenaSim.resetEpisode();
    applyConfig(config);
    arena.resetTrail();
    plotBuffer.clear();
    accumulator = 0;
  },
  onSpeed: (next) => {
    speed = next;
  },
  onMode: (next) => {
    mode = next;
    config.mode = next;
    document.body.classList.remove("replay-mode");
    document.body.classList.add("sandbox-open");
    applyConfig(config);
    arena.resetTrail();
    plotBuffer.clear();
    syncUrl();
  },
  onEnabled: (id, on) => {
    config.enabled[id] = on;
    if (mode === "arena") {
      arenaSim.setEnabled(id, on);
    }
    syncUrl();
  },
  onSolo: (id) => {
    config.solo = id;
    if (mode === "solo") {
      applyConfig(config);
      arena.resetTrail();
      plotBuffer.clear();
    }
    syncUrl();
  },
  onVehiclePreset: (id: VehiclePresetId) => {
    config.vehicle = id;
    config.params = cloneVehicleParams(id);
    arenaSim.setVehicleParams(config.params);
    panel.setVehicle(config.params);
    arenaSim.resetEpisode();
    applyConfig(config);
    arena.resetTrail();
    plotBuffer.clear();
    accumulator = 0;
    syncUrl();
  },
  onVehicleParams: (params) => {
    config.vehicle = "custom";
    config.params = params;
    arenaSim.setVehicleParams(params);
    syncUrl();
  },
  onFaults: (faults) => {
    config.faults = cloneFaults(faults);
    arenaSim.setFaults(faults);
    syncUrl();
  },
  onScenario: (id: ScenarioId) => {
    const scenario = SCENARIOS[id];
    config = {
      ...defaultConfig(),
      scenario: id,
      vehicle: scenario.vehicle,
      params: scenarioParams(scenario),
      faults: cloneFaults(scenario.faults),
      enabled: {
        pid: scenario.controllers.includes("pid"),
        lqr: scenario.controllers.includes("lqr"),
        mpc: scenario.controllers.includes("mpc"),
      },
      mode: "arena",
    };
    mode = "arena";
    arenaSim.resetEpisode();
    applyConfig(config);
    panel.setVehicle(config.params);
    panel.setFaults(config.faults);
    panel.setMode("arena");
    panel.setEnabled(config.enabled);
    arena.resetTrail();
    plotBuffer.clear();
    syncUrl();
  },
  onCopyLink: async () => {
    const url = `${window.location.origin}${window.location.pathname}${configToQuery(config)}`;
    try {
      await navigator.clipboard.writeText(url);
      panel.setCopyStatus("Scenario link copied");
    } catch {
      panel.setCopyStatus(url);
    }
  },
  onLqrWeights: (weights) => {
    config.lqr = weights;
    arenaSim.setLqrWeights(weights);
    syncUrl();
  },
  onMpcWeights: (weights) => {
    config.mpc = weights;
    arenaSim.setMpcWeights(weights);
    syncUrl();
  },
  onRunDesignCheck: () => {
    runCheck();
  },
  onApplyFix: (fix) => {
    applyAdvisorPatch(fix);
    runCheck("retest");
  },
  onUndo: () => {
    const previous = history.pop();
    if (!previous) return;
    config = previous;
    mode = config.mode === "solo" ? "solo" : "arena";
    arenaSim.resetEpisode();
    applyConfig(config);
    panel.setVehicle(config.params);
    panel.setFaults(config.faults);
    panel.setGains(config.gains);
    panel.setMode(config.mode === "solo" ? "solo" : "arena");
    panel.setEnabled(config.enabled);
    panel.setUndoEnabled(history.length > 0);
    arena.resetTrail();
    plotBuffer.clear();
    syncUrl();
    runCheck();
  },
  onAutoScalePid: () => {
    pushHistory();
    config.gains = autoScalePid(config.params);
    arenaSim.setGains(config.gains);
    panel.setGains(config.gains);
    syncUrl();
  },
});

panel.setVehicle(config.params);
panel.setFaults(config.faults);
panel.setGains(config.gains);
panel.setMode(config.mode === "solo" ? "solo" : "arena");
panel.setEnabled(config.enabled);
applyReplayChrome(config);

function applyReplayChrome(cfg: PlaygroundConfig): void {
  const replay = cfg.mode === "replay";
  document.body.classList.toggle("replay-mode", replay);
  const banner = document.getElementById("verdict-banner");
  if (banner) {
    banner.hidden = !replay;
    banner.classList.remove("pass", "warn", "fail");
    if (cfg.verdict === "pass" || cfg.verdict === "warn" || cfg.verdict === "fail") {
      banner.classList.add(cfg.verdict);
    }
  }
  const title = document.getElementById("verdict-title");
  const summary = document.getElementById("verdict-summary");
  const layout = document.getElementById("verdict-layout");
  const twr = document.getElementById("verdict-twr");
  const grade = document.getElementById("verdict-grade");
  if (title) title.textContent = replay ? `${(cfg.verdict ?? "replay").toUpperCase()} · ${cfg.layout ?? "airframe"}` : "Awaiting analysis";
  if (summary) summary.textContent = cfg.summary ?? "Replay view hides the manual sandbox so a generated link stays readable.";
  if (layout) layout.textContent = cfg.layout ?? "—";
  if (twr) twr.textContent = cfg.twr !== undefined ? `${cfg.twr.toFixed(2)}×` : "—";
  if (grade) grade.textContent = cfg.verdict ?? "—";
}

document.getElementById("btn-toggle-sandbox")?.addEventListener("click", () => {
  if (!document.body.classList.contains("replay-mode")) {
    document.body.classList.add("replay-mode");
    document.body.classList.add("sandbox-open");
    const banner = document.getElementById("verdict-banner");
    if (banner) banner.hidden = false;
    return;
  }
  document.body.classList.toggle("sandbox-open");
});
document.getElementById("btn-toggle-replay")?.addEventListener("click", () => {
  document.body.classList.add("replay-mode");
  document.body.classList.remove("sandbox-open");
  const banner = document.getElementById("verdict-banner");
  if (banner) banner.hidden = false;
});

requireCanvas("arena").addEventListener("click", (event) => {
  const world = arena.canvasToWorld(event.clientX, event.clientY);
  const z = Math.max(0.4, Math.min(6.6, world.z));
  const x = Math.max(-4.6, Math.min(4.6, world.x));
  arenaSim.setTarget(x, z);
});

function recordPlots(): void {
  const snap = arenaSim.snapshot();
  plotBuffer.push(
    snap.time,
    snap.target,
    snap.agents.map((agent) => ({
      id: agent.id,
      x: agent.state.x,
      z: agent.state.z,
      thetaDeg: (agent.state.theta * 180) / Math.PI,
      thrustTotal: agent.control.totalThrust,
    })),
  );
}

function frame(now: number): void {
  const rawDt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;

  if (!paused) {
    accumulator += rawDt * speed;
    let steps = 0;
    while (accumulator >= PHYSICS_DT && steps < 24) {
      arenaSim.step();
      accumulator -= PHYSICS_DT;
      steps += 1;
    }
    recordPlots();
  }

  const snap = arenaSim.snapshot();
  for (const agent of snap.agents) {
    if (agent.visible) {
      arena.pushTrail(agent.id, agent.state.x, agent.state.z);
    }
  }
  arena.draw(snap);
  plots.draw(plotBuffer);
  const primary = snap.agents[0];
  if (primary) {
    panel.renderMetrics(primary.metrics);
    panel.renderChokepoints(
      computeChokepoints(snap.params, snap.faults, {
        saturatedFraction: primary.saturationFraction,
        headroom: primary.headroom,
      }),
    );
  }
  panel.renderComparison(snap.agents);
  panel.setDiagnosis(flightStatusFromSnapshot(snap));
  requestAnimationFrame(frame);
}

recordPlots();
requestAnimationFrame(frame);
