export interface TooltipCopy {
  title: string;
  body: string;
}

const COPY: Record<string, TooltipCopy> = {
  mass: {
    title: "Mass",
    body: "Mass is the vehicle weight in kilograms. Raising it lowers Hover TWR and climb authority; lowering it makes the same motors more agile. A healthy trainer sits near 0.5 kg with Hover TWR above 1.6×.",
  },
  arm: {
    title: "Arm Length",
    body: "Arm Length is the rotor moment arm. Longer arms increase torque for the same differential thrust; shorter arms reduce attitude authority. Keep enough arm length for motor-loss recovery without making inertia huge.",
  },
  inertia: {
    title: "Moment of Inertia",
    body: "Moment of Inertia I is how hard the airframe is to rotate. Higher I slows attitude response; lower I makes tilt snappier and easier to overshoot. Match I to mass and arm length for the airframe class.",
  },
  tmax: {
    title: "Max Rotor Thrust",
    body: "Max Rotor Thrust is the per-rotor ceiling in newtons. Raising it increases Hover TWR and saturation headroom; lowering it causes sag and failed recoveries. Target Hover TWR above 1.6×, ideally near 2× or more.",
  },
  tau: {
    title: "ESC Lag τ_m",
    body: "ESC Lag τ_m is the motor first-order time constant. Larger lag adds phase delay and can destabilize attitude; near-zero lag is ideal but less realistic. Small quads are often healthy around 20–40 ms.",
  },
  kp: {
    title: "Kp",
    body: "Kp is proportional gain: it reacts to current error. Raising Kp speeds the response and can increase overshoot; lowering it makes the loop sluggish. Tune Kp first, then add Kd to damp the motion.",
  },
  ki: {
    title: "Ki",
    body: "Ki is integral gain: it removes steady-state error from wind or trim bias. Raising Ki rejects constant disturbances faster but can wind up; lowering it leaves residual error. Keep Ki modest relative to Kp.",
  },
  kd: {
    title: "Kd",
    body: "Kd is derivative gain: it brakes the motion using measured rate. Raising Kd reduces overshoot; lowering Kd lets the vehicle coast past the waypoint. Too much Kd amplifies sensor noise.",
  },
  lqrQ: {
    title: "LQR Q scale",
    body: "Q scale weights state error in the LQR/LQI cost. Raising Q tracks harder and uses more effort; lowering Q is gentler. Start at 1.0 and move slowly.",
  },
  lqrR: {
    title: "LQR R scale",
    body: "R scale weights control effort. Raising R makes LQR/LQI cheaper and slower; lowering R allows more aggressive thrust and torque. Balance R against Q rather than changing one in isolation.",
  },
  lqrQi: {
    title: "Integral Q",
    body: "Integral Q weights the LQI integrators that reject steady wind. Raising it removes offset faster; setting it near zero behaves like plain LQR. Use a moderate value when Crosswind Gust Rejection leaves a bias.",
  },
  mpcQ: {
    title: "MPC Q scale",
    body: "MPC Q scale weights predicted tracking error. Raising it makes MPC chase the waypoint harder inside the tilt and thrust limits; lowering it prefers smoother plans.",
  },
  mpcR: {
    title: "MPC R scale",
    body: "MPC R scale weights planned thrust and torque effort. Raising R yields gentler plans; lowering R spends more actuator authority to reduce predicted error.",
  },
  motorLoss: {
    title: "Motor loss",
    body: "Motor loss is the fractional thrust lost on the selected rotor. Raising it creates asymmetric thrust and torque; 0% is healthy. 35% is a severe but recoverable stress case on a well-margined airframe.",
  },
  sag: {
    title: "Battery sag",
    body: "Battery sag lowers the thrust ceiling. Raising sag reduces climb and saturation headroom; 0% is a full pack. The Design Check uses a 20% sag case.",
  },
  sensorLag: {
    title: "Sensor lag",
    body: "Sensor lag delays the state seen by the controllers. More lag eats phase margin; 0 ms is ideal. Around 100 ms is a harsh but flyable case when the estimator compensates.",
  },
  noise: {
    title: "IMU noise",
    body: "IMU noise σ adds random error to tilt and rate measurements. Raising it makes derivative action jittery; 0 is a clean sensor. Keep noise small unless you are testing the estimator.",
  },
  gps: {
    title: "GPS dropout",
    body: "GPS dropout freezes position measurements and forces dead-reckoning. Turn it on to test estimator recovery; leave it off for nominal tracking.",
  },
  twr: {
    title: "Hover TWR",
    body: "Hover TWR is maximum thrust divided by weight. Below 1.2× is a Fail, 1.2–1.6× is Warn, and above 1.6× is Pass. Raise Max Rotor Thrust or reduce Mass to improve it.",
  },
  lat: {
    title: "Peak tilt / lateral accel",
    body: "This is the largest sustainable lateral acceleration under the tilt and thrust limits. Higher values mean stronger waypoint authority. Very low values usually mean the airframe cannot tilt or climb.",
  },
  att: {
    title: "Attitude authority",
    body: "Attitude authority is τ_max / I, the peak angular acceleration. Higher values recover tilt faster after gusts or motor loss. Low values mean the airframe is sluggish in rotation.",
  },
  sat: {
    title: "Actuator headroom",
    body: "Headroom is unused rotor margin; Saturation % is how often a rotor sits on its limit. Healthy flight keeps saturation brief. Persistent saturation usually means a hardware or fault limit.",
  },
  motor: {
    title: "Motor-loss margin",
    body: "Motor-loss margin asks whether remaining thrust and torque can still hold hover and attitude under the active fault. Recoverable is the healthy target.",
  },
  overshoot: {
    title: "Overshoot",
    body: "Overshoot is how far the response travels past the waypoint, as a percent of the step. Lower is tighter tracking. Large overshoot with healthy Hover TWR is usually a Tuning Limit.",
  },
  settle: {
    title: "Settling Time",
    body: "Settling Time is when the response enters and stays inside the ±2% band. Shorter is better. If it never settles, check saturation, faults, or overly soft gains.",
  },
  sse: {
    title: "Steady-State Error",
    body: "Steady-State Error is the remaining distance to the waypoint. Near zero is healthy. Persistent error with unsaturated motors often means missing integral action or a sensor fault.",
  },
  satpct: {
    title: "Saturation %",
    body: "Saturation % is the share of time a rotor command is on its limit. Brief spikes during a step are normal. Sustained high values point to low Hover TWR or an aggressive tune.",
  },
};

export function tooltipCopy(id: string): TooltipCopy | null {
  return COPY[id] ?? null;
}

export class TooltipLayer {
  private readonly tip: HTMLDivElement;
  private pinned: HTMLElement | null = null;

  constructor() {
    this.tip = document.createElement("div");
    this.tip.className = "tooltip-portal";
    this.tip.hidden = true;
    this.tip.setAttribute("role", "tooltip");
    document.body.appendChild(this.tip);
    window.addEventListener("scroll", () => this.hide(), true);
    window.addEventListener("resize", () => this.hide());
  }

  bind(root: HTMLElement): void {
    const badgeFrom = (event: Event): HTMLElement | null => {
      const target = event.target;
      if (!(target instanceof Element)) return null;
      return target.closest<HTMLElement>("[data-tip]");
    };
    root.addEventListener("mouseover", (event) => {
      const badge = badgeFrom(event);
      if (badge) this.show(badge);
    });
    root.addEventListener("focusin", (event) => {
      const badge = badgeFrom(event);
      if (badge) this.show(badge);
    });
    root.addEventListener("mouseout", (event) => {
      const badge = badgeFrom(event);
      if (badge && this.pinned !== badge) this.hide();
    });
    root.addEventListener("focusout", (event) => {
      const badge = badgeFrom(event);
      if (badge && this.pinned !== badge) this.hide();
    });
    root.addEventListener("click", (event) => {
      const badge = badgeFrom(event);
      if (!badge) return;
      event.preventDefault();
      event.stopPropagation();
      if (this.pinned === badge) {
        this.pinned = null;
        this.hide();
      } else {
        this.pinned = badge;
        this.show(badge);
      }
    });
  }

  private show(badge: HTMLElement): void {
    const copy = tooltipCopy(badge.dataset.tip ?? "");
    if (!copy) return;
    this.tip.innerHTML = `<strong>${copy.title}</strong><p>${copy.body}</p>`;
    this.tip.hidden = false;
    const rect = badge.getBoundingClientRect();
    const tipRect = this.tip.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    let top = rect.bottom + 8;
    left = Math.max(8, Math.min(left, window.innerWidth - tipRect.width - 8));
    if (top + tipRect.height > window.innerHeight - 8) {
      top = rect.top - tipRect.height - 8;
    }
    this.tip.style.left = `${left}px`;
    this.tip.style.top = `${Math.max(8, top)}px`;
  }

  private hide(): void {
    this.tip.hidden = true;
  }
}

export function tipBadge(id: string): string {
  return `<button type="button" class="tip-badge" data-tip="${id}" aria-label="Help: ${id}">?</button>`;
}
