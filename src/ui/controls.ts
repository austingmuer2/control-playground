import { cloneGains, DEFAULT_GAINS, type CascadeGains } from "../control/gains";
import type { LqrWeights } from "../control/lqr";
import type { MpcWeights } from "../control/mpc";
import type { PidGains } from "../control/pid";
import type { ControllerId } from "../control/types";
import type { ChokepointReport } from "../analysis/chokepoints";
import type { LiveMetricsSnapshot } from "../metrics/stepResponse";
import { cloneFaults, DEFAULT_FAULTS, type FaultConfig, type MotorSide } from "../sim/faults";
import type { AgentTelemetry } from "../sim/lockstep";
import { cloneParams, DEFAULT_PARAMS } from "../sim/params";
import { SCENARIO_IDS, SCENARIOS, type ScenarioId } from "../sim/scenarios";
import type { QuadParams } from "../sim/types";
import { VEHICLE_PRESET_IDS, VEHICLE_PRESETS, VEHICLE_SLIDER_LIMITS, type VehiclePresetId } from "../sim/vehicles";
import type { StressSuiteReport, SuggestedFix } from "../advisor/types";
import { formatMetric } from "./format";
import { TooltipLayer } from "./tooltips";

export type SpeedMultiplier = 0.5 | 1 | 2;
export type ArenaMode = "solo" | "arena";

export interface UiBindings {
  onGainsChange: (gains: CascadeGains) => void;
  onResetGains: () => void;
  onGust: (strength: number, directionDeg: number) => void;
  onPauseToggle: () => void;
  onResetState: () => void;
  onSpeed: (speed: SpeedMultiplier) => void;
  onMode: (mode: ArenaMode) => void;
  onEnabled: (id: ControllerId, on: boolean) => void;
  onSolo: (id: ControllerId) => void;
  onVehiclePreset: (id: VehiclePresetId) => void;
  onVehicleParams: (params: QuadParams) => void;
  onFaults: (faults: FaultConfig) => void;
  onScenario: (id: ScenarioId) => void;
  onCopyLink: () => void;
  onLqrWeights: (weights: LqrWeights) => void;
  onMpcWeights: (weights: MpcWeights) => void;
  onRunDesignCheck: () => void;
  onApplyFix: (fix: SuggestedFix) => void;
  onUndo: () => void;
  onAutoScalePid: () => void;
}

interface SliderSpec {
  loop: keyof CascadeGains;
  key: keyof PidGains;
  id: string;
  min: number;
  max: number;
  step: number;
}

const SLIDERS: SliderSpec[] = [
  { loop: "x", key: "kp", id: "x-kp", min: 0, max: 1.2, step: 0.005 },
  { loop: "x", key: "ki", id: "x-ki", min: 0, max: 0.25, step: 0.001 },
  { loop: "x", key: "kd", id: "x-kd", min: 0, max: 0.8, step: 0.005 },
  { loop: "z", key: "kp", id: "z-kp", min: 0, max: 12, step: 0.05 },
  { loop: "z", key: "ki", id: "z-ki", min: 0, max: 6, step: 0.05 },
  { loop: "z", key: "kd", id: "z-kd", min: 0, max: 8, step: 0.05 },
  { loop: "theta", key: "kp", id: "th-kp", min: 0, max: 1.5, step: 0.005 },
  { loop: "theta", key: "ki", id: "th-ki", min: 0, max: 0.25, step: 0.001 },
  { loop: "theta", key: "kd", id: "th-kd", min: 0, max: 0.2, step: 0.001 },
];

export class ControlPanel {
  private gains: CascadeGains = cloneGains(DEFAULT_GAINS);
  private params: QuadParams = cloneParams(DEFAULT_PARAMS);
  private faults: FaultConfig = cloneFaults(DEFAULT_FAULTS);
  private paused = false;
  private speed: SpeedMultiplier = 1;
  private mode: ArenaMode = "arena";
  private readonly root: HTMLElement;
  private readonly bindings: UiBindings;
  private readonly tips: TooltipLayer;
  private latestFixes: SuggestedFix[] = [];

  constructor(root: HTMLElement, bindings: UiBindings) {
    this.root = root;
    this.bindings = bindings;
    this.tips = new TooltipLayer();
    this.mountPresetButtons();
    this.bindTabs();
    this.bindSliders();
    this.bindVehicleSliders();
    this.bindFaults();
    this.bindButtons();
    this.syncGainInputs();
    this.syncVehicleInputs();
    this.syncFaultInputs();
    this.tips.bind(this.root);
  }

  setDiagnosis(text: string): void {
    this.setText("#diagnosis-strip", text);
    const strip = this.root.querySelector("#diagnosis-strip");
    if (!(strip instanceof HTMLElement)) return;
    strip.classList.toggle("crash", /crashed|diverged/.test(text));
    strip.classList.toggle("ok", /settled cleanly/.test(text));
  }

  setUndoEnabled(enabled: boolean): void {
    const button = this.root.querySelector<HTMLButtonElement>("#btn-undo");
    if (button) button.disabled = !enabled;
  }

  renderDesignCheck(report: StressSuiteReport, delta?: string): void {
    this.setText("#design-class", `${report.classification} · Hover TWR ${report.hoverTwr.toFixed(2)}× · ${report.elapsedMs.toFixed(0)} ms`);
    this.setText("#design-score", `${report.passingTests}/4 Passing`);
    if (delta) this.setText("#retest-delta", delta);
    const results = this.root.querySelector("#stress-results");
    if (results) {
      results.innerHTML = report.tests
        .map((test) => {
          const rows = test.controllers
            .map(
              (row) =>
                `${row.controller.toUpperCase()} ${row.grade} · OS ${row.overshootPct.toFixed(0)}% · SSE ${row.steadyStateError.toFixed(2)} m · tilt ${row.peakTiltDeg.toFixed(0)}° · sat ${row.saturationPct.toFixed(0)}%`,
            )
            .join("<br>");
          return `<div class="stress-row"><span class="badge ${test.grade}">${test.grade}</span> <strong>${test.name}</strong><br>${rows}</div>`;
        })
        .join("");
    }
    this.latestFixes = report.fixes;
    const list = this.root.querySelector("#fix-list");
    if (list) {
      list.innerHTML = report.fixes
        .map(
          (fix, index) =>
            `<div class="fix-card"><strong>${fix.change}</strong><p>${fix.why}</p><button type="button" data-fix="${index}">Apply & Re-Test</button></div>`,
        )
        .join("");
      list.querySelectorAll("button").forEach((button) => {
        button.addEventListener("click", () => {
          const fix = this.latestFixes[Number(button.getAttribute("data-fix"))];
          if (fix) this.bindings.onApplyFix(fix);
        });
      });
    }
  }

  getGains(): CascadeGains {
    return cloneGains(this.gains);
  }

  setGains(gains: CascadeGains): void {
    this.gains = cloneGains(gains);
    this.syncGainInputs();
  }

  setVehicle(params: QuadParams): void {
    this.params = cloneParams(params);
    this.syncVehicleInputs();
  }

  setFaults(faults: FaultConfig): void {
    this.faults = cloneFaults(faults);
    this.syncFaultInputs();
  }

  setMode(mode: ArenaMode): void {
    this.mode = mode;
    this.root.querySelector("#btn-mode-solo")?.classList.toggle("active", mode === "solo");
    this.root.querySelector("#btn-mode-arena")?.classList.toggle("active", mode === "arena");
  }

  setEnabled(enabled: Record<ControllerId, boolean>): void {
    (["pid", "lqr", "mpc"] as const).forEach((id) => {
      const input = this.root.querySelector<HTMLInputElement>(`#en-${id}`);
      if (input) input.checked = enabled[id];
    });
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    const button = this.root.querySelector<HTMLButtonElement>("#btn-pause");
    if (button) button.textContent = paused ? "Resume" : "Pause";
  }

  setSpeed(speed: SpeedMultiplier): void {
    this.speed = speed;
    for (const value of [0.5, 1, 2] as const) {
      const button = this.root.querySelector<HTMLButtonElement>(`#btn-speed-${String(value).replace(".", "")}`);
      button?.classList.toggle("active", value === speed);
    }
  }

  setCopyStatus(text: string): void {
    this.setText("#copy-status", text);
  }

  renderMetrics(metrics: LiveMetricsSnapshot): void {
    this.setText("#metric-overshoot", formatMetric(metrics.overshootPct, 1, " %"));
    this.setText(
      "#metric-overshoot-axes",
      `${metrics.x.overshootPct.toFixed(1)}% / ${metrics.z.overshootPct.toFixed(1)}%`,
    );
    this.setText("#metric-settling", formatMetric(metrics.settlingTime, 2, " s"));
    this.setText("#metric-sse", formatMetric(metrics.steadyStateError, 3, " m"));
    this.setText("#metric-rise", formatMetric(metrics.riseTime, 2, " s"));
    this.setText("#metric-tilt", formatMetric(metrics.peakTiltDeg, 1, " °"));
    this.setText("#metric-status", metrics.settled ? "settled" : "tracking");
  }

  renderChokepoints(report: ChokepointReport): void {
    const list = this.root.querySelector("#chokepoint-list");
    if (!list) return;
    list.innerHTML = report.checks
      .map(
        (check) =>
          `<div><dt>${check.label} <button type="button" class="tip-badge" data-tip="${check.id}">?</button></dt><dd><span class="badge ${check.status}">${check.status}</span> ${check.value}</dd></div>`,
      )
      .join("");
  }

  renderComparison(agents: AgentTelemetry[]): void {
    const body = this.root.querySelector("#compare-body");
    if (!body) return;
    body.innerHTML = agents
      .map((agent) => {
        const m = agent.metrics;
        const status = agent.crashed ? "crashed" : agent.diverged ? "diverged" : m.settled ? "settled" : "tracking";
        return `<tr>
          <td>${agent.name}</td>
          <td>${formatMetric(m.overshootPct, 1, "%")}</td>
          <td>${formatMetric(m.settlingTime, 2, " s")}</td>
          <td>${formatMetric(m.steadyStateError, 3, " m")}</td>
          <td>${formatMetric(m.peakTiltDeg, 1, "°")}</td>
          <td>${(agent.saturationFraction * 100).toFixed(0)}%</td>
          <td>${status}</td>
        </tr>`;
      })
      .join("");
  }

  private mountPresetButtons(): void {
    const vehicles = this.root.querySelector("#vehicle-presets");
    if (vehicles) {
      vehicles.innerHTML = VEHICLE_PRESET_IDS.map(
        (id) => `<button type="button" data-vehicle="${id}">${VEHICLE_PRESETS[id].name}</button>`,
      ).join("");
      vehicles.querySelectorAll("button").forEach((button) => {
        button.addEventListener("click", () => {
          const id = button.getAttribute("data-vehicle") as VehiclePresetId;
          this.bindings.onVehiclePreset(id);
        });
      });
    }
    const scenarioSelect = this.root.querySelector<HTMLSelectElement>("#scenario-select");
    if (scenarioSelect) {
      scenarioSelect.innerHTML = SCENARIO_IDS.map((id) => `<option value="${id}">${SCENARIOS[id].name}</option>`).join("");
      scenarioSelect.addEventListener("change", () => {
        this.bindings.onScenario(scenarioSelect.value as ScenarioId);
      });
    }
  }

  private bindTabs(): void {
    this.root.querySelectorAll<HTMLButtonElement>(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const id = tab.dataset.tab;
        this.root.querySelectorAll(".tab").forEach((el) => el.classList.toggle("active", el === tab));
        this.root.querySelectorAll<HTMLElement>(".tab-panel").forEach((panel) => {
          panel.classList.toggle("active", panel.dataset.panel === id);
        });
      });
    });
  }

  private bindSliders(): void {
    for (const spec of SLIDERS) {
      const input = this.root.querySelector<HTMLInputElement>(`#${spec.id}`);
      const readout = this.root.querySelector<HTMLElement>(`#${spec.id}-val`);
      if (!input) continue;
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String(spec.step);
      input.addEventListener("input", () => {
        const value = Number(input.value);
        this.gains[spec.loop][spec.key] = value;
        if (readout) readout.textContent = value.toFixed(3);
        this.bindings.onGainsChange(this.getGains());
      });
    }

    this.bindWeight("lqr-q", "lqr-q-val", () => this.emitLqr());
    this.bindWeight("lqr-r", "lqr-r-val", () => this.emitLqr());
    this.bindWeight("lqr-qi", "lqr-qi-val", () => this.emitLqr());
    this.bindWeight("mpc-q", "mpc-q-val", () => this.emitMpc());
    this.bindWeight("mpc-r", "mpc-r-val", () => this.emitMpc());
  }

  private bindWeight(id: string, valId: string, emit: () => void): void {
    const input = this.root.querySelector<HTMLInputElement>(`#${id}`);
    const readout = this.root.querySelector<HTMLElement>(`#${valId}`);
    input?.addEventListener("input", () => {
      if (readout) readout.textContent = Number(input.value).toFixed(2);
      emit();
    });
  }

  private emitLqr(): void {
    this.bindings.onLqrWeights({
      qScale: Number(this.root.querySelector<HTMLInputElement>("#lqr-q")?.value ?? 1),
      rScale: Number(this.root.querySelector<HTMLInputElement>("#lqr-r")?.value ?? 1),
      qiScale: Number(this.root.querySelector<HTMLInputElement>("#lqr-qi")?.value ?? 1),
    });
  }

  private emitMpc(): void {
    this.bindings.onMpcWeights({
      qScale: Number(this.root.querySelector<HTMLInputElement>("#mpc-q")?.value ?? 1),
      rScale: Number(this.root.querySelector<HTMLInputElement>("#mpc-r")?.value ?? 1),
      horizon: 12,
      rateHz: 40,
    });
  }

  private bindVehicleSliders(): void {
    const bind = (id: string, key: keyof typeof VEHICLE_SLIDER_LIMITS, digits: number) => {
      const input = this.root.querySelector<HTMLInputElement>(`#${id}`);
      const limits = VEHICLE_SLIDER_LIMITS[key];
      if (!input) return;
      input.min = String(limits.min);
      input.max = String(limits.max);
      input.step = String(limits.step);
      input.addEventListener("input", () => {
        const value = Number(input.value);
        if (key === "mass") this.params.mass = value;
        if (key === "armLength") this.params.armLength = value;
        if (key === "inertia") this.params.inertia = value;
        if (key === "maxThrustPerRotor") this.params.maxThrustPerRotor = value;
        if (key === "motorTau") this.params.motorTau = value;
        this.syncVehicleInputs();
        this.bindings.onVehicleParams(cloneParams(this.params));
        void digits;
      });
    };
    bind("veh-mass", "mass", 2);
    bind("veh-arm", "armLength", 3);
    bind("veh-inertia", "inertia", 4);
    bind("veh-tmax", "maxThrustPerRotor", 1);
    bind("veh-tau", "motorTau", 3);
  }

  private bindFaults(): void {
    const emit = () => this.bindings.onFaults(cloneFaults(this.faults));
    this.root.querySelector<HTMLSelectElement>("#fault-side")?.addEventListener("change", (event) => {
      this.faults.motorSide = (event.target as HTMLSelectElement).value as MotorSide;
      emit();
    });
    this.bindFaultSlider("fault-mloss", "fault-mloss-val", (v) => {
      this.faults.motorLoss = v / 100;
    }, 0, emit);
    this.bindFaultSlider("fault-sag", "fault-sag-val", (v) => {
      this.faults.batterySag = v / 100;
    }, 0, emit);
    this.bindFaultSlider("fault-slag", "fault-slag-val", (v) => {
      this.faults.sensorLagMs = v;
    }, 0, emit);
    this.bindFaultSlider("fault-noise", "fault-noise-val", (v) => {
      this.faults.imuNoise = v;
    }, 3, emit);
    this.bindFaultSlider("fault-gpsT", "fault-gpsT-val", (v) => {
      this.faults.gpsDropoutSeconds = v;
    }, 1, emit);
    this.root.querySelector<HTMLInputElement>("#fault-mlag")?.addEventListener("change", (event) => {
      this.faults.motorLag = (event.target as HTMLInputElement).checked;
      emit();
    });
    this.root.querySelector<HTMLInputElement>("#fault-est")?.addEventListener("change", (event) => {
      this.faults.useEstimator = (event.target as HTMLInputElement).checked;
      emit();
    });
    this.root.querySelector<HTMLInputElement>("#fault-gps")?.addEventListener("change", (event) => {
      this.faults.gpsDropout = (event.target as HTMLInputElement).checked;
      emit();
    });
    this.root.querySelector("#btn-severe-motor")?.addEventListener("click", () => {
      this.faults.motorSide = this.faults.motorSide === "none" ? "right" : this.faults.motorSide;
      this.faults.motorLoss = 0.55;
      this.syncFaultInputs();
      emit();
    });
  }

  private bindFaultSlider(
    id: string,
    valId: string,
    assign: (value: number) => void,
    digits: number,
    emit: () => void,
  ): void {
    const input = this.root.querySelector<HTMLInputElement>(`#${id}`);
    const readout = this.root.querySelector<HTMLElement>(`#${valId}`);
    input?.addEventListener("input", () => {
      const value = Number(input.value);
      assign(value);
      if (readout) readout.textContent = value.toFixed(digits);
      emit();
    });
  }

  private bindButtons(): void {
    this.root.querySelector("#btn-reset-gains")?.addEventListener("click", () => {
      this.gains = cloneGains(DEFAULT_GAINS);
      this.syncGainInputs();
      this.bindings.onResetGains();
    });
    this.root.querySelector("#btn-gust")?.addEventListener("click", () => {
      const strength = Number(this.root.querySelector<HTMLInputElement>("#gust-strength")?.value ?? 2.4);
      const direction = Number(this.root.querySelector<HTMLInputElement>("#gust-direction")?.value ?? 0);
      this.bindings.onGust(strength, direction);
    });
    this.root.querySelector("#btn-pause")?.addEventListener("click", () => this.bindings.onPauseToggle());
    this.root.querySelector("#btn-reset")?.addEventListener("click", () => this.bindings.onResetState());
    this.root.querySelector("#btn-copy-link")?.addEventListener("click", () => this.bindings.onCopyLink());
    this.root.querySelector("#btn-run-check")?.addEventListener("click", () => this.bindings.onRunDesignCheck());
    this.root.querySelector("#btn-undo")?.addEventListener("click", () => this.bindings.onUndo());
    this.root.querySelector("#btn-autoscale-pid")?.addEventListener("click", () => this.bindings.onAutoScalePid());
    this.root.querySelector("#btn-quick-sag")?.addEventListener("click", () => {
      this.faults.batterySag = 0.2;
      this.syncFaultInputs();
      this.bindings.onFaults(cloneFaults(this.faults));
    });
    this.root.querySelector("#btn-quick-lag")?.addEventListener("click", () => {
      this.faults.sensorLagMs = 100;
      this.syncFaultInputs();
      this.bindings.onFaults(cloneFaults(this.faults));
    });
    this.root.querySelector("#btn-mode-solo")?.addEventListener("click", () => {
      this.setMode("solo");
      this.bindings.onMode("solo");
    });
    this.root.querySelector("#btn-mode-arena")?.addEventListener("click", () => {
      this.setMode("arena");
      this.bindings.onMode("arena");
    });
    (["pid", "lqr", "mpc"] as const).forEach((id) => {
      this.root.querySelector<HTMLInputElement>(`#en-${id}`)?.addEventListener("change", (event) => {
        this.bindings.onEnabled(id, (event.target as HTMLInputElement).checked);
      });
    });
    this.root.querySelector<HTMLSelectElement>("#solo-controller")?.addEventListener("change", (event) => {
      this.bindings.onSolo((event.target as HTMLSelectElement).value as ControllerId);
    });

    for (const value of [0.5, 1, 2] as const) {
      const id = `#btn-speed-${String(value).replace(".", "")}`;
      this.root.querySelector(id)?.addEventListener("click", () => {
        this.setSpeed(value);
        this.bindings.onSpeed(value);
      });
    }

    const strength = this.root.querySelector<HTMLInputElement>("#gust-strength");
    const strengthVal = this.root.querySelector<HTMLElement>("#gust-strength-val");
    strength?.addEventListener("input", () => {
      if (strengthVal) strengthVal.textContent = Number(strength.value).toFixed(1);
    });
    const direction = this.root.querySelector<HTMLInputElement>("#gust-direction");
    const directionVal = this.root.querySelector<HTMLElement>("#gust-direction-val");
    direction?.addEventListener("input", () => {
      if (directionVal) directionVal.textContent = `${Number(direction.value).toFixed(0)}°`;
    });

    this.setPaused(this.paused);
    this.setSpeed(this.speed);
    this.setMode(this.mode);
  }

  private syncGainInputs(): void {
    for (const spec of SLIDERS) {
      const input = this.root.querySelector<HTMLInputElement>(`#${spec.id}`);
      const readout = this.root.querySelector<HTMLElement>(`#${spec.id}-val`);
      const value = this.gains[spec.loop][spec.key];
      if (input) input.value = String(value);
      if (readout) readout.textContent = value.toFixed(3);
    }
  }

  private syncVehicleInputs(): void {
    const set = (id: string, valId: string, value: number, digits: number) => {
      const input = this.root.querySelector<HTMLInputElement>(`#${id}`);
      const readout = this.root.querySelector<HTMLElement>(`#${valId}`);
      if (input) input.value = String(value);
      if (readout) readout.textContent = value.toFixed(digits);
    };
    set("veh-mass", "veh-mass-val", this.params.mass, 2);
    set("veh-arm", "veh-arm-val", this.params.armLength, 3);
    set("veh-inertia", "veh-inertia-val", this.params.inertia, 4);
    set("veh-tmax", "veh-tmax-val", this.params.maxThrustPerRotor, 1);
    set("veh-tau", "veh-tau-val", this.params.motorTau, 3);
  }

  private syncFaultInputs(): void {
    const side = this.root.querySelector<HTMLSelectElement>("#fault-side");
    if (side) side.value = this.faults.motorSide;
    const set = (id: string, valId: string, value: number, digits: number) => {
      const input = this.root.querySelector<HTMLInputElement>(`#${id}`);
      const readout = this.root.querySelector<HTMLElement>(`#${valId}`);
      if (input) input.value = String(value);
      if (readout) readout.textContent = value.toFixed(digits);
    };
    set("fault-mloss", "fault-mloss-val", this.faults.motorLoss * 100, 0);
    set("fault-sag", "fault-sag-val", this.faults.batterySag * 100, 0);
    set("fault-slag", "fault-slag-val", this.faults.sensorLagMs, 0);
    set("fault-noise", "fault-noise-val", this.faults.imuNoise, 3);
    set("fault-gpsT", "fault-gpsT-val", this.faults.gpsDropoutSeconds, 1);
    const lag = this.root.querySelector<HTMLInputElement>("#fault-mlag");
    if (lag) lag.checked = this.faults.motorLag;
    const est = this.root.querySelector<HTMLInputElement>("#fault-est");
    if (est) est.checked = this.faults.useEstimator;
    const gps = this.root.querySelector<HTMLInputElement>("#fault-gps");
    if (gps) gps.checked = this.faults.gpsDropout;
  }

  private setText(selector: string, value: string): void {
    const el = this.root.querySelector(selector);
    if (el) el.textContent = value;
  }
}
