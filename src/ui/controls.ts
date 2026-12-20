import { cloneGains, DEFAULT_GAINS, type CascadeGains } from "../control/gains";
import type { PidGains } from "../control/pid";
import { formatMetric } from "./format";
import type { LiveMetricsSnapshot } from "../metrics/stepResponse";

export type SpeedMultiplier = 0.5 | 1 | 2;

export interface UiBindings {
  onGainsChange: (gains: CascadeGains) => void;
  onResetGains: () => void;
  onGust: (strength: number, directionDeg: number) => void;
  onPauseToggle: () => void;
  onResetState: () => void;
  onSpeed: (speed: SpeedMultiplier) => void;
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
  private paused = false;
  private speed: SpeedMultiplier = 1;

  private readonly root: HTMLElement;
  private readonly bindings: UiBindings;

  constructor(root: HTMLElement, bindings: UiBindings) {
    this.root = root;
    this.bindings = bindings;
    this.bindSliders();
    this.bindButtons();
    this.syncGainInputs();
  }

  getGains(): CascadeGains {
    return cloneGains(this.gains);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    const button = this.root.querySelector<HTMLButtonElement>("#btn-pause");
    if (button) {
      button.textContent = paused ? "Resume" : "Pause";
    }
  }

  setSpeed(speed: SpeedMultiplier): void {
    this.speed = speed;
    for (const value of [0.5, 1, 2] as const) {
      const button = this.root.querySelector<HTMLButtonElement>(`#btn-speed-${String(value).replace(".", "")}`);
      button?.classList.toggle("active", value === speed);
    }
  }

  renderMetrics(metrics: LiveMetricsSnapshot): void {
    this.setText("#metric-overshoot", formatMetric(metrics.overshootPct, 1, " %"));
    this.setText("#metric-settling", formatMetric(metrics.settlingTime, 2, " s"));
    this.setText("#metric-sse", formatMetric(metrics.steadyStateError, 3, " m"));
    this.setText("#metric-rise", formatMetric(metrics.riseTime, 2, " s"));
    this.setText("#metric-tilt", formatMetric(metrics.peakTiltDeg, 1, " °"));
    this.setText("#metric-status", metrics.settled ? "settled" : "tracking");
  }

  private bindSliders(): void {
    for (const spec of SLIDERS) {
      const input = this.root.querySelector<HTMLInputElement>(`#${spec.id}`);
      const readout = this.root.querySelector<HTMLElement>(`#${spec.id}-val`);
      if (!input) {
        continue;
      }
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String(spec.step);
      input.addEventListener("input", () => {
        const value = Number(input.value);
        this.gains[spec.loop][spec.key] = value;
        if (readout) {
          readout.textContent = value.toFixed(3);
        }
        this.bindings.onGainsChange(this.getGains());
      });
    }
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

    this.root.querySelector("#btn-pause")?.addEventListener("click", () => {
      this.bindings.onPauseToggle();
    });
    this.root.querySelector("#btn-reset")?.addEventListener("click", () => {
      this.bindings.onResetState();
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
      if (strengthVal) {
        strengthVal.textContent = Number(strength.value).toFixed(1);
      }
    });
    const direction = this.root.querySelector<HTMLInputElement>("#gust-direction");
    const directionVal = this.root.querySelector<HTMLElement>("#gust-direction-val");
    direction?.addEventListener("input", () => {
      if (directionVal) {
        directionVal.textContent = `${Number(direction.value).toFixed(0)}°`;
      }
    });

    this.setPaused(this.paused);
    this.setSpeed(this.speed);
  }

  private syncGainInputs(): void {
    for (const spec of SLIDERS) {
      const input = this.root.querySelector<HTMLInputElement>(`#${spec.id}`);
      const readout = this.root.querySelector<HTMLElement>(`#${spec.id}-val`);
      const value = this.gains[spec.loop][spec.key];
      if (input) {
        input.value = String(value);
      }
      if (readout) {
        readout.textContent = value.toFixed(3);
      }
    }
  }

  private setText(selector: string, value: string): void {
    const el = this.root.querySelector(selector);
    if (el) {
      el.textContent = value;
    }
  }
}
