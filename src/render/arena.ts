import type { SimSnapshot } from "../sim/simulation";
import { THEME } from "./theme";

export interface ArenaView {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

export const DEFAULT_VIEW: ArenaView = {
  xMin: -5,
  xMax: 5,
  zMin: 0,
  zMax: 7,
};

export interface TrailPoint {
  x: number;
  z: number;
}

export class ArenaRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private view: ArenaView = { ...DEFAULT_VIEW };
  private trail: TrailPoint[] = [];
  private readonly maxTrail = 720;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D canvas context unavailable");
    }
    this.canvas = canvas;
    this.ctx = ctx;
  }

  resetTrail(): void {
    this.trail = [];
  }

  pushTrail(x: number, z: number): void {
    const last = this.trail[this.trail.length - 1];
    if (last && Math.hypot(x - last.x, z - last.z) < 0.012) {
      return;
    }
    this.trail.push({ x, z });
    if (this.trail.length > this.maxTrail) {
      this.trail.shift();
    }
  }

  canvasToWorld(clientX: number, clientY: number): { x: number; z: number } {
    const rect = this.canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * this.canvas.width;
    const py = ((clientY - rect.top) / rect.height) * this.canvas.height;
    return this.pixelToWorld(px, py);
  }

  draw(snapshot: SimSnapshot): void {
    this.resize();
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = THEME.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    this.drawGrid();
    this.drawGround();
    this.drawTrail();
    this.drawTarget(snapshot.target.x, snapshot.target.z);
    this.drawWind(snapshot);
    this.drawQuadrotor(snapshot);
    this.drawHud(snapshot);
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

  private worldToPixel(x: number, z: number): { px: number; py: number } {
    const { canvas, view } = this;
    const px = ((x - view.xMin) / (view.xMax - view.xMin)) * canvas.width;
    const py = ((view.zMax - z) / (view.zMax - view.zMin)) * canvas.height;
    return { px, py };
  }

  private pixelToWorld(px: number, py: number): { x: number; z: number } {
    const { canvas, view } = this;
    const x = view.xMin + (px / canvas.width) * (view.xMax - view.xMin);
    const z = view.zMax - (py / canvas.height) * (view.zMax - view.zMin);
    return { x, z };
  }

  private drawGrid(): void {
    const { ctx, view } = this;
    ctx.lineWidth = 1;
    ctx.font = `${11 * this.dpr()}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = THEME.muted;

    for (let x = Math.ceil(view.xMin); x <= view.xMax; x += 1) {
      const a = this.worldToPixel(x, view.zMin);
      const b = this.worldToPixel(x, view.zMax);
      ctx.strokeStyle = x === 0 ? THEME.axis : x % 2 === 0 ? THEME.gridMajor : THEME.grid;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py);
      ctx.lineTo(b.px, b.py);
      ctx.stroke();
      if (x !== 0) {
        ctx.fillText(`${x}`, a.px + 4 * this.dpr(), a.py - 12 * this.dpr());
      }
    }

    for (let z = Math.ceil(view.zMin); z <= Math.floor(view.zMax); z += 1) {
      const a = this.worldToPixel(view.xMin, z);
      const b = this.worldToPixel(view.xMax, z);
      ctx.strokeStyle = z === 0 ? THEME.axis : z % 2 === 0 ? THEME.gridMajor : THEME.grid;
      ctx.beginPath();
      ctx.moveTo(a.px, a.py);
      ctx.lineTo(b.px, b.py);
      ctx.stroke();
      if (z > 0 && a.py > 18 * this.dpr()) {
        ctx.fillText(`${z} m`, a.px + 8 * this.dpr(), a.py - 6 * this.dpr());
      }
    }
  }

  private drawGround(): void {
    const { ctx, canvas } = this;
    const ground = this.worldToPixel(this.view.xMin, 0);
    ctx.fillStyle = THEME.ground;
    ctx.fillRect(0, ground.py, canvas.width, canvas.height - ground.py);
    ctx.strokeStyle = THEME.axis;
    ctx.beginPath();
    ctx.moveTo(0, ground.py);
    ctx.lineTo(canvas.width, ground.py);
    ctx.stroke();
  }

  private drawTrail(): void {
    if (this.trail.length < 2) {
      return;
    }
    const { ctx } = this;
    ctx.strokeStyle = THEME.trail;
    ctx.lineWidth = 2 * this.dpr();
    ctx.beginPath();
    this.trail.forEach((point, index) => {
      const { px, py } = this.worldToPixel(point.x, point.z);
      if (index === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    });
    ctx.stroke();
  }

  private drawTarget(x: number, z: number): void {
    const { ctx } = this;
    const { px, py } = this.worldToPixel(x, z);
    const r = 10 * this.dpr();
    ctx.strokeStyle = THEME.target;
    ctx.lineWidth = 1.6 * this.dpr();
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(px - r * 1.6, py);
    ctx.lineTo(px + r * 1.6, py);
    ctx.moveTo(px, py - r * 1.6);
    ctx.lineTo(px, py + r * 1.6);
    ctx.stroke();
  }

  private drawWind(snapshot: SimSnapshot): void {
    if (!snapshot.wind.active || snapshot.wind.magnitude < 0.02) {
      return;
    }
    const { ctx } = this;
    const origin = this.worldToPixel(snapshot.state.x, snapshot.state.z - 0.55);
    const scale = 28 * this.dpr();
    const dx = snapshot.wind.fx * scale;
    const dy = -snapshot.wind.fz * scale;
    ctx.strokeStyle = THEME.wind;
    ctx.fillStyle = THEME.wind;
    ctx.lineWidth = 2 * this.dpr();
    ctx.beginPath();
    ctx.moveTo(origin.px, origin.py);
    ctx.lineTo(origin.px + dx, origin.py + dy);
    ctx.stroke();
    const angle = Math.atan2(dy, dx);
    ctx.beginPath();
    ctx.moveTo(origin.px + dx, origin.py + dy);
    ctx.lineTo(
      origin.px + dx - 10 * this.dpr() * Math.cos(angle - 0.4),
      origin.py + dy - 10 * this.dpr() * Math.sin(angle - 0.4),
    );
    ctx.lineTo(
      origin.px + dx - 10 * this.dpr() * Math.cos(angle + 0.4),
      origin.py + dy - 10 * this.dpr() * Math.sin(angle + 0.4),
    );
    ctx.closePath();
    ctx.fill();
    ctx.font = `${11 * this.dpr()}px ui-sans-serif, system-ui, sans-serif`;
    const gustLabel = `gust ${snapshot.wind.magnitude.toFixed(2)} N`;
    const gustLabelW = ctx.measureText(gustLabel).width;
    const labelX = Math.min(
      this.canvas.width - gustLabelW - 8 * this.dpr(),
      Math.max(8 * this.dpr(), origin.px + 8 * this.dpr()),
    );
    const labelY = Math.min(this.canvas.height - 10 * this.dpr(), origin.py + 16 * this.dpr());
    ctx.fillText(gustLabel, labelX, labelY);
  }

  private drawQuadrotor(snapshot: SimSnapshot): void {
    const { ctx } = this;
    const { x, z, theta } = snapshot.state;
    const arm = 0.28;
    const leftWorld = {
      x: x - arm * Math.cos(theta),
      z: z - arm * Math.sin(theta),
    };
    const rightWorld = {
      x: x + arm * Math.cos(theta),
      z: z + arm * Math.sin(theta),
    };
    const left = this.worldToPixel(leftWorld.x, leftWorld.z);
    const right = this.worldToPixel(rightWorld.x, rightWorld.z);
    const body = this.worldToPixel(x, z);

    this.drawPlume(left.px, left.py, theta, snapshot.control.thrusts.left);
    this.drawPlume(right.px, right.py, theta, snapshot.control.thrusts.right);

    ctx.strokeStyle = THEME.body;
    ctx.lineWidth = 4 * this.dpr();
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(left.px, left.py);
    ctx.lineTo(right.px, right.py);
    ctx.stroke();

    ctx.fillStyle = THEME.accent;
    ctx.beginPath();
    ctx.arc(body.px, body.py, 5 * this.dpr(), 0, Math.PI * 2);
    ctx.fill();

    this.drawRotor(left.px, left.py, theta);
    this.drawRotor(right.px, right.py, theta);
  }

  private drawRotor(px: number, py: number, theta: number): void {
    const { ctx } = this;
    const span = 12 * this.dpr();
    ctx.strokeStyle = THEME.rotor;
    ctx.lineWidth = 2 * this.dpr();
    ctx.beginPath();
    ctx.moveTo(px - span * Math.cos(theta), py + span * Math.sin(theta));
    ctx.lineTo(px + span * Math.cos(theta), py - span * Math.sin(theta));
    ctx.stroke();
  }

  private drawPlume(px: number, py: number, theta: number, thrust: number): void {
    const { ctx } = this;
    const mag = Math.max(0, thrust);
    const length = (10 + mag * 7) * this.dpr();
    const width = (4 + mag * 1.4) * this.dpr();
    const dx = Math.sin(theta);
    const dy = Math.cos(theta);
    const tipX = px + dx * length;
    const tipY = py + dy * length;
    ctx.fillStyle = THEME.plume;
    ctx.beginPath();
    ctx.moveTo(px - dy * width, py + dx * width);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(px + dy * width, py - dx * width);
    ctx.closePath();
    ctx.fill();
  }

  private drawHud(snapshot: SimSnapshot): void {
    const { ctx } = this;
    const dpr = this.dpr();
    const tiltDeg = (snapshot.state.theta * 180) / Math.PI;
    const lines = [
      `t = ${snapshot.time.toFixed(2)} s`,
      `x = ${snapshot.state.x.toFixed(2)} m    z = ${snapshot.state.z.toFixed(2)} m`,
      `θ = ${tiltDeg.toFixed(1)}°    T = ${snapshot.control.totalThrust.toFixed(2)} N`,
    ];
    const boxW = 228 * dpr;
    const boxH = 62 * dpr;
    const boxX = this.canvas.width - boxW - 10 * dpr;
    ctx.fillStyle = "rgba(7, 11, 20, 0.78)";
    ctx.fillRect(boxX, 10 * dpr, boxW, boxH);
    ctx.fillStyle = THEME.text;
    ctx.font = `${12 * dpr}px ui-sans-serif, system-ui, sans-serif`;
    lines.forEach((line, i) => {
      ctx.fillText(line, boxX + 8 * dpr, 28 * dpr + i * 16 * dpr);
    });
  }

  private dpr(): number {
    return Math.max(1, window.devicePixelRatio || 1);
  }
}
