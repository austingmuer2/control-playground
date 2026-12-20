import type { ControllerId } from "../control/types";
import { CONTROLLER_COLORS } from "../control/types";
import type { AgentTelemetry, ArenaSnapshot } from "../sim/lockstep";
import { thrustPlumeSize } from "./plume";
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
  private trails = new Map<ControllerId, TrailPoint[]>();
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
    this.trails.clear();
  }

  pushTrail(id: ControllerId, x: number, z: number): void {
    const trail = this.trails.get(id) ?? [];
    const last = trail[trail.length - 1];
    if (last && Math.hypot(x - last.x, z - last.z) < 0.012) {
      this.trails.set(id, trail);
      return;
    }
    trail.push({ x, z });
    if (trail.length > this.maxTrail) {
      trail.shift();
    }
    this.trails.set(id, trail);
  }

  canvasToWorld(clientX: number, clientY: number): { x: number; z: number } {
    const rect = this.canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * this.canvas.width;
    const py = ((clientY - rect.top) / rect.height) * this.canvas.height;
    return this.pixelToWorld(px, py);
  }

  draw(snapshot: ArenaSnapshot): void {
    this.resize();
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = THEME.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    this.drawGrid();
    this.drawGround();
    this.drawTarget(snapshot.target.x, snapshot.target.z);
    const visible = snapshot.agents.filter((agent) => agent.visible);
    for (const agent of visible) {
      this.drawTrail(agent.id);
    }
    const primary = visible[0] ?? snapshot.agents[0];
    if (primary) {
      this.drawWind(snapshot, primary);
    }
    visible.forEach((agent, index) => {
      this.drawQuadrotor(agent, index === visible.length - 1, snapshot.params.maxThrustPerRotor);
    });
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

  private drawTrail(id: ControllerId): void {
    const trail = this.trails.get(id) ?? [];
    if (trail.length < 2) {
      return;
    }
    const { ctx } = this;
    ctx.strokeStyle = CONTROLLER_COLORS[id];
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 2 * this.dpr();
    ctx.beginPath();
    trail.forEach((point, index) => {
      const { px, py } = this.worldToPixel(point.x, point.z);
      if (index === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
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

  private drawWind(snapshot: ArenaSnapshot, agent: AgentTelemetry): void {
    if (snapshot.wind.magnitude < 0.02) {
      return;
    }
    const { ctx } = this;
    const origin = this.worldToPixel(agent.state.x, agent.state.z - 0.55);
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
    ctx.font = `${11 * this.dpr()}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(`wind ${snapshot.wind.magnitude.toFixed(2)} N`, origin.px + 8 * this.dpr(), origin.py + 16 * this.dpr());
  }

  private drawQuadrotor(agent: AgentTelemetry, solid: boolean, maxThrustPerRotor: number): void {
    const { ctx } = this;
    const { x, z, theta } = agent.state;
    const arm = 0.28;
    const leftWorld = { x: x - arm * Math.cos(theta), z: z - arm * Math.sin(theta) };
    const rightWorld = { x: x + arm * Math.cos(theta), z: z + arm * Math.sin(theta) };
    const left = this.worldToPixel(leftWorld.x, leftWorld.z);
    const right = this.worldToPixel(rightWorld.x, rightWorld.z);
    const body = this.worldToPixel(x, z);
    const color = CONTROLLER_COLORS[agent.id];

    ctx.globalAlpha = solid ? 1 : 0.55;
    this.drawPlume(left.px, left.py, theta, agent.control.thrusts.left, maxThrustPerRotor);
    this.drawPlume(right.px, right.py, theta, agent.control.thrusts.right, maxThrustPerRotor);

    ctx.strokeStyle = color;
    ctx.lineWidth = 4 * this.dpr();
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(left.px, left.py);
    ctx.lineTo(right.px, right.py);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(body.px, body.py, 5 * this.dpr(), 0, Math.PI * 2);
    ctx.fill();

    this.drawRotor(left.px, left.py, theta, color);
    this.drawRotor(right.px, right.py, theta, color);
    ctx.globalAlpha = 1;

    ctx.fillStyle = color;
    ctx.font = `${11 * this.dpr()}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(agent.id.toUpperCase(), body.px + 8 * this.dpr(), body.py - 10 * this.dpr());
  }

  private drawRotor(px: number, py: number, theta: number, color: string): void {
    const { ctx } = this;
    const span = 12 * this.dpr();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * this.dpr();
    ctx.beginPath();
    ctx.moveTo(px - span * Math.cos(theta), py + span * Math.sin(theta));
    ctx.lineTo(px + span * Math.cos(theta), py - span * Math.sin(theta));
    ctx.stroke();
  }

  private drawPlume(px: number, py: number, theta: number, thrust: number, maxThrustPerRotor: number): void {
    const { ctx } = this;
    const rotorSpan = 12 * this.dpr();
    const { length, width } = thrustPlumeSize(thrust, maxThrustPerRotor, rotorSpan);
    const dx = Math.sin(theta);
    const dy = Math.cos(theta);
    ctx.fillStyle = THEME.plume;
    ctx.beginPath();
    ctx.moveTo(px - dy * width, py + dx * width);
    ctx.lineTo(px + dx * length, py + dy * length);
    ctx.lineTo(px + dy * width, py - dx * width);
    ctx.closePath();
    ctx.fill();
  }

  private drawHud(snapshot: ArenaSnapshot): void {
    const { ctx } = this;
    const dpr = this.dpr();
    const lines = [`t = ${snapshot.time.toFixed(2)} s`];
    for (const agent of snapshot.agents) {
      const flag = agent.crashed ? " CRASH" : agent.diverged ? " DIV" : "";
      lines.push(
        `${agent.id.toUpperCase()}  x=${agent.state.x.toFixed(2)} z=${agent.state.z.toFixed(2)} θ=${((agent.state.theta * 180) / Math.PI).toFixed(1)}°${flag}`,
      );
    }
    const boxW = 280 * dpr;
    const boxH = (18 + lines.length * 16) * dpr;
    const boxX = this.canvas.width - boxW - 10 * dpr;
    ctx.fillStyle = "rgba(7, 11, 20, 0.78)";
    ctx.fillRect(boxX, 10 * dpr, boxW, boxH);
    ctx.font = `${12 * dpr}px ui-sans-serif, system-ui, sans-serif`;
    lines.forEach((line, i) => {
      const agent = snapshot.agents[i - 1];
      ctx.fillStyle = i === 0 || !agent ? THEME.text : CONTROLLER_COLORS[agent.id];
      ctx.fillText(line, boxX + 8 * dpr, 28 * dpr + i * 16 * dpr);
    });
  }

  private dpr(): number {
    return Math.max(1, window.devicePixelRatio || 1);
  }
}
