import "./style.css";
import { DEFAULT_GAINS } from "./control/gains";
import { ArenaRenderer } from "./render/arena";
import { PlotBuffer, PlotRenderer } from "./render/plots";
import { PHYSICS_DT } from "./sim/params";
import { Simulation } from "./sim/simulation";
import { ControlPanel, type SpeedMultiplier } from "./ui/controls";
import { degToRad } from "./ui/format";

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

const sim = new Simulation();
const arena = new ArenaRenderer(requireCanvas("arena"));
const plots = new PlotRenderer(requireCanvas("plots"));
const plotBuffer = new PlotBuffer();
const uiRoot = requireElement("app");

let paused = false;
let speed: SpeedMultiplier = 1;
let accumulator = 0;
let lastFrame = performance.now();

const panel = new ControlPanel(uiRoot, {
  onGainsChange: (gains) => {
    sim.setGains(gains);
  },
  onResetGains: () => {
    sim.setGains(DEFAULT_GAINS);
  },
  onGust: (strength, directionDeg) => {
    sim.triggerGust(strength, degToRad(directionDeg));
  },
  onPauseToggle: () => {
    paused = !paused;
    panel.setPaused(paused);
  },
  onResetState: () => {
    sim.reset(false);
    arena.resetTrail();
    plotBuffer.clear();
    accumulator = 0;
  },
  onSpeed: (next) => {
    speed = next;
  },
});

requireCanvas("arena").addEventListener("click", (event) => {
  const world = arena.canvasToWorld(event.clientX, event.clientY);
  const z = Math.max(0.4, Math.min(6.6, world.z));
  const x = Math.max(-4.6, Math.min(4.6, world.x));
  sim.setTarget(x, z);
});

function recordPlots(): void {
  const snap = sim.snapshot();
  plotBuffer.push({
    t: snap.time,
    x: snap.state.x,
    xDes: snap.target.x,
    z: snap.state.z,
    zDes: snap.target.z,
    thetaDeg: (snap.state.theta * 180) / Math.PI,
    thrustTotal: snap.control.totalThrust,
    thrustLeft: snap.control.thrusts.left,
    thrustRight: snap.control.thrusts.right,
  });
}

function frame(now: number): void {
  const rawDt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;

  if (!paused) {
    accumulator += rawDt * speed;
    let steps = 0;
    while (accumulator >= PHYSICS_DT && steps < 24) {
      sim.step();
      accumulator -= PHYSICS_DT;
      steps += 1;
    }
    recordPlots();
  }

  const snap = sim.snapshot();
  arena.pushTrail(snap.state.x, snap.state.z);
  arena.draw(snap);
  plots.draw(plotBuffer);
  panel.renderMetrics(sim.getMetrics().snapshot());
  requestAnimationFrame(frame);
}

recordPlots();
requestAnimationFrame(frame);
