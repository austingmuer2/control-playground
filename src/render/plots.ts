import type { ControllerId } from "../control/types";
import { CONTROLLER_COLORS } from "../control/types";
import { THEME } from "./theme";

export interface PlotSeries {
  label: string;
  color: string;
  values: number[];
  dashed?: boolean;
}

export interface PlotPanel {
  title: string;
  unit: string;
  series: PlotSeries[];
}

interface AgentSeries {
  x: number[];
  z: number[];
  thetaDeg: number[];
  thrustTotal: number[];
}

export class PlotBuffer {
  readonly capacity: number;
  readonly time: number[] = [];
  readonly xDes: number[] = [];
  readonly zDes: number[] = [];
  private readonly agents = new Map<ControllerId, AgentSeries>();

  constructor(capacity = 480) {
    this.capacity = capacity;
  }

  clear(): void {
    this.time.length = 0;
    this.xDes.length = 0;
    this.zDes.length = 0;
    this.agents.clear();
  }

  push(
    t: number,
    target: { x: number; z: number },
    samples: Array<{ id: ControllerId; x: number; z: number; thetaDeg: number; thrustTotal: number }>,
  ): void {
    this.time.push(t);
    this.xDes.push(target.x);
    this.zDes.push(target.z);
    for (const sample of samples) {
      const series = this.agents.get(sample.id) ?? { x: [], z: [], thetaDeg: [], thrustTotal: [] };
      series.x.push(sample.x);
      series.z.push(sample.z);
      series.thetaDeg.push(sample.thetaDeg);
      series.thrustTotal.push(sample.thrustTotal);
      this.agents.set(sample.id, series);
    }
    if (this.time.length > this.capacity) {
      this.time.shift();
      this.xDes.shift();
      this.zDes.shift();
      for (const series of this.agents.values()) {
        series.x.shift();
        series.z.shift();
        series.thetaDeg.shift();
        series.thrustTotal.shift();
      }
    }
  }

  agent(id: ControllerId): AgentSeries | undefined {
    return this.agents.get(id);
  }

  ids(): ControllerId[] {
    return [...this.agents.keys()];
  }
}

export class PlotRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D canvas context unavailable");
    }
    this.canvas = canvas;
    this.ctx = ctx;
  }

  draw(buffer: PlotBuffer): void {
    this.resize();
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = THEME.panel;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const pos: PlotSeries[] = [
      { label: "x*", color: THEME.muted, values: buffer.xDes, dashed: true },
      { label: "z*", color: THEME.plotZ, values: buffer.zDes, dashed: true },
    ];
    const tilt: PlotSeries[] = [];
    const thrust: PlotSeries[] = [];
    for (const id of buffer.ids()) {
      const series = buffer.agent(id);
      if (!series) continue;
      const color = CONTROLLER_COLORS[id];
      pos.push({ label: `${id} x`, color, values: series.x });
      pos.push({ label: `${id} z`, color, values: series.z, dashed: true });
      tilt.push({ label: id, color, values: series.thetaDeg });
      thrust.push({ label: id, color, values: series.thrustTotal });
    }

    const panels: PlotPanel[] = [
      { title: "Position", unit: "m", series: pos },
      { title: "Tilt θ", unit: "deg", series: tilt },
      { title: "Thrust", unit: "N", series: thrust },
    ];

    const gap = 8 * this.dpr();
    const panelH = (canvas.height - gap * (panels.length + 1)) / panels.length;
    panels.forEach((panel, index) => {
      const y = gap + index * (panelH + gap);
      this.drawPanel(panel, gap, y, canvas.width - gap * 2, panelH, buffer.time);
    });
  }

  private drawPanel(panel: PlotPanel, x: number, y: number, w: number, h: number, time: number[]): void {
    const { ctx } = this;
    const dpr = this.dpr();
    ctx.fillStyle = THEME.panelAlt;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = THEME.gridMajor;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = THEME.text;
    ctx.font = `${12 * dpr}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(`${panel.title} (${panel.unit})`, x + 8 * dpr, y + 16 * dpr);

    let legendX = x + 118 * dpr;
    let legendY = y + 16 * dpr;
    panel.series.forEach((series) => {
      const width = ctx.measureText(series.label).width + 10 * dpr;
      if (legendX + width > x + w - 8 * dpr) {
        legendX = x + 8 * dpr;
        legendY += 12 * dpr;
      }
      ctx.fillStyle = series.color;
      ctx.fillText(series.label, legendX, legendY);
      legendX += width;
    });

    const padL = 46 * dpr;
    const padR = 10 * dpr;
    const padT = (legendY > y + 16 * dpr ? 40 : 24) * dpr;
    const padB = 16 * dpr;
    const plotX = x + padL;
    const plotY = y + padT;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const values = panel.series.flatMap((s) => s.values);
    let yMin = values.length ? Math.min(...values) : -1;
    let yMax = values.length ? Math.max(...values) : 1;
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
      yMin = -1;
      yMax = 1;
    }
    if (Math.abs(yMax - yMin) < 1e-6) {
      yMin -= 1;
      yMax += 1;
    }
    const margin = 0.12 * (yMax - yMin);
    yMin -= margin;
    yMax += margin;

    ctx.strokeStyle = THEME.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i += 1) {
      const gy = plotY + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();
    }

    ctx.fillStyle = THEME.muted;
    ctx.font = `${10 * dpr}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(yMax.toFixed(1), x + 6 * dpr, plotY + 8 * dpr);
    ctx.fillText(yMin.toFixed(1), x + 6 * dpr, plotY + plotH);

    const t0 = time[0] ?? 0;
    const t1 = time[time.length - 1] ?? 1;
    const tSpan = Math.max(1e-6, t1 - t0);

    panel.series.forEach((series) => {
      if (series.values.length < 2) {
        return;
      }
      ctx.strokeStyle = series.color;
      ctx.setLineDash(series.dashed ? [4 * dpr, 4 * dpr] : []);
      ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath();
      series.values.forEach((value, i) => {
        const t = time[i] ?? t0;
        const px = plotX + ((t - t0) / tSpan) * plotW;
        const py = plotY + ((yMax - value) / (yMax - yMin)) * plotH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    });
  }

  private resize(): void {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  private dpr(): number {
    return Math.max(1, window.devicePixelRatio || 1);
  }
}
