import { THEME } from "./theme";

export interface PlotSeries {
  label: string;
  color: string;
  values: number[];
}

export interface PlotPanel {
  title: string;
  unit: string;
  series: PlotSeries[];
  yMin?: number;
  yMax?: number;
}

export class PlotBuffer {
  readonly capacity: number;
  readonly time: number[] = [];
  readonly x: number[] = [];
  readonly xDes: number[] = [];
  readonly z: number[] = [];
  readonly zDes: number[] = [];
  readonly thetaDeg: number[] = [];
  readonly thrustTotal: number[] = [];
  readonly thrustLeft: number[] = [];
  readonly thrustRight: number[] = [];

  constructor(capacity = 480) {
    this.capacity = capacity;
  }

  clear(): void {
    this.time.length = 0;
    this.x.length = 0;
    this.xDes.length = 0;
    this.z.length = 0;
    this.zDes.length = 0;
    this.thetaDeg.length = 0;
    this.thrustTotal.length = 0;
    this.thrustLeft.length = 0;
    this.thrustRight.length = 0;
  }

  push(sample: {
    t: number;
    x: number;
    xDes: number;
    z: number;
    zDes: number;
    thetaDeg: number;
    thrustTotal: number;
    thrustLeft: number;
    thrustRight: number;
  }): void {
    this.time.push(sample.t);
    this.x.push(sample.x);
    this.xDes.push(sample.xDes);
    this.z.push(sample.z);
    this.zDes.push(sample.zDes);
    this.thetaDeg.push(sample.thetaDeg);
    this.thrustTotal.push(sample.thrustTotal);
    this.thrustLeft.push(sample.thrustLeft);
    this.thrustRight.push(sample.thrustRight);
    if (this.time.length > this.capacity) {
      this.time.shift();
      this.x.shift();
      this.xDes.shift();
      this.z.shift();
      this.zDes.shift();
      this.thetaDeg.shift();
      this.thrustTotal.shift();
      this.thrustLeft.shift();
      this.thrustRight.shift();
    }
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

    const panels: PlotPanel[] = [
      {
        title: "Position",
        unit: "m",
        series: [
          { label: "x", color: THEME.plotX, values: buffer.x },
          { label: "x*", color: THEME.plotX, values: buffer.xDes },
          { label: "z", color: THEME.plotZ, values: buffer.z },
          { label: "z*", color: THEME.plotZ, values: buffer.zDes },
        ],
      },
      {
        title: "Tilt θ",
        unit: "deg",
        series: [{ label: "θ", color: THEME.plotTheta, values: buffer.thetaDeg }],
      },
      {
        title: "Thrust",
        unit: "N",
        series: [
          { label: "T", color: THEME.plotTotal, values: buffer.thrustTotal },
          { label: "L", color: THEME.plotLeft, values: buffer.thrustLeft },
          { label: "R", color: THEME.plotRight, values: buffer.thrustRight },
        ],
      },
    ];

    const gap = 8 * this.dpr();
    const panelH = (canvas.height - gap * (panels.length + 1)) / panels.length;
    panels.forEach((panel, index) => {
      const y = gap + index * (panelH + gap);
      this.drawPanel(panel, gap, y, canvas.width - gap * 2, panelH, buffer.time);
    });
  }

  private drawPanel(
    panel: PlotPanel,
    x: number,
    y: number,
    w: number,
    h: number,
    time: number[],
  ): void {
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
    panel.series.forEach((series) => {
      ctx.fillStyle = series.color;
      ctx.globalAlpha = series.label.endsWith("*") ? 0.7 : 1;
      ctx.fillText(series.label, legendX, y + 16 * dpr);
      legendX += ctx.measureText(series.label).width + 10 * dpr;
      ctx.globalAlpha = 1;
    });

    const padL = 46 * dpr;
    const padR = 10 * dpr;
    const padT = 24 * dpr;
    const padB = 16 * dpr;
    const plotX = x + padL;
    const plotY = y + padT;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const values = panel.series.flatMap((s) => s.values);
    let yMin = panel.yMin ?? (values.length ? Math.min(...values) : -1);
    let yMax = panel.yMax ?? (values.length ? Math.max(...values) : 1);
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
      ctx.globalAlpha = series.label.endsWith("*") ? 0.55 : 1;
      ctx.setLineDash(series.label.endsWith("*") ? [4 * dpr, 4 * dpr] : []);
      ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath();
      series.values.forEach((value, i) => {
        const t = time[i] ?? t0;
        const px = plotX + ((t - t0) / tSpan) * plotW;
        const py = plotY + ((yMax - value) / (yMax - yMin)) * plotH;
        if (i === 0) {
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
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
