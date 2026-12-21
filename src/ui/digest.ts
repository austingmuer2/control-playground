import { hoverTwr } from "../analysis/chokepoints";
import type { DesignVerdict, VerdictGrade } from "../analysis/verdict";
import type { PlaygroundConfig } from "./urlConfig";

export type DigestGrade = VerdictGrade | "unknown";

export interface DesignDigest {
  verdict: DigestGrade;
  verdictLabel: string;
  layout: string;
  thrustMargin: string;
  cgStatus: string;
  worstCase: string;
  takeaway: string;
}

export interface DigestElement {
  hidden?: boolean;
  textContent: string | null;
  classList: {
    add: (...tokens: string[]) => void;
    remove: (...tokens: string[]) => void;
  };
}

export interface DigestDocument {
  getElementById(id: string): DigestElement | null;
}

const WINGED_LAYOUTS = new Set(["quadplane_vtol", "tailsitter_vtol", "fixed-wing"]);
const GRADE_RANK: Record<VerdictGrade, number> = { fail: 3, warn: 2, pass: 1 };

export function digestFromVerdict(verdict: DesignVerdict): DesignDigest {
  return {
    verdict: verdict.verdict,
    verdictLabel: verdict.verdict.toUpperCase(),
    layout: verdict.layout,
    thrustMargin: formatThrustMargin(verdict.hoverTwr),
    cgStatus: formatCgStatus(verdict),
    worstCase: formatWorstCase(verdict),
    takeaway: clipTakeaway(verdict.summary),
  };
}

export function buildDesignDigest(cfg: PlaygroundConfig): DesignDigest {
  const verdict = normalizeGrade(cfg.verdict);
  const layout = cfg.layout ?? "airframe";
  const twr = cfg.twr ?? hoverTwr(cfg.params);
  return {
    verdict,
    verdictLabel: verdict === "unknown" ? "REPLAY" : verdict.toUpperCase(),
    layout,
    thrustMargin: formatThrustMargin(twr),
    cgStatus: cfg.cg?.trim() || fallbackCgStatus(layout),
    worstCase: cfg.worst?.trim() || fallbackWorstCase(cfg.summary),
    takeaway: clipTakeaway(cfg.summary ?? "Replay view hides the manual sandbox so a generated link stays readable."),
  };
}

export function renderDesignDigestHtml(digest: DesignDigest): string {
  return [
    `<section class="verdict-banner design-digest ${digest.verdict}">`,
    `<p class="eyebrow">Design Digest</p>`,
    `<h2>${escapeHtml(digest.verdictLabel)} · ${escapeHtml(digest.layout)}</h2>`,
    `<dl>`,
    `<div><dt>Thrust margin</dt><dd>${escapeHtml(digest.thrustMargin)}</dd></div>`,
    `<div><dt>CG status</dt><dd>${escapeHtml(digest.cgStatus)}</dd></div>`,
    `<div><dt>Worst gust/fault</dt><dd>${escapeHtml(digest.worstCase)}</dd></div>`,
    `</dl>`,
    `<p class="digest-takeaway">${escapeHtml(digest.takeaway)}</p>`,
    `</section>`,
  ].join("");
}

export function applyDesignDigest(doc: DigestDocument, cfg: PlaygroundConfig, replay: boolean): void {
  const banner = doc.getElementById("verdict-banner");
  if (banner) {
    banner.hidden = !replay;
    banner.classList.remove("pass", "warn", "fail");
    const grade = normalizeGrade(cfg.verdict);
    if (grade === "pass" || grade === "warn" || grade === "fail") {
      banner.classList.add(grade);
    }
  }
  if (!replay) return;

  const digest = buildDesignDigest(cfg);
  setText(doc, "verdict-title", `${digest.verdictLabel} · ${digest.layout}`);
  setText(doc, "verdict-summary", digest.takeaway);
  setText(doc, "verdict-layout", digest.layout);
  setText(doc, "verdict-twr", digest.thrustMargin);
  setText(doc, "verdict-grade", digest.verdictLabel);
  setText(doc, "digest-thrust", digest.thrustMargin);
  setText(doc, "digest-cg", digest.cgStatus);
  setText(doc, "digest-worst", digest.worstCase);
}

function formatThrustMargin(twr: number): string {
  return `${twr.toFixed(2)}× hover T/W`;
}

function formatCgStatus(verdict: DesignVerdict): string {
  const stability = verdict.stability;
  if (stability?.applicable) {
    return `loaded ${stability.loadedStaticMarginPct.toFixed(1)}% MAC · empty ${stability.emptyStaticMarginPct.toFixed(1)}% MAC`;
  }
  return fallbackCgStatus(verdict.layout);
}

function formatWorstCase(verdict: DesignVerdict): string {
  const stress = verdict.stress;
  if (stress?.tests.length) {
    const worst = [...stress.tests].sort((a, b) => GRADE_RANK[b.grade] - GRADE_RANK[a.grade] || gustFaultRank(b.id) - gustFaultRank(a.id))[0]!;
    return `${shortStressName(worst.id)} ${worst.grade} · ${stress.passingTests}/4`;
  }
  const gust = verdict.envelope?.axes.find((axis) => axis.axis === "gustMs");
  if (gust?.furthestValue != null) {
    return `gust ceiling ${gust.furthestValue.toFixed(1)} m/s`;
  }
  return fallbackWorstCase(verdict.summary);
}

function fallbackCgStatus(layout: string): string {
  if (WINGED_LAYOUTS.has(layout)) return "CG margin not encoded in this replay link";
  return `n/a · ${layout} has no wing`;
}

function fallbackWorstCase(summary: string | undefined): string {
  if (summary && /gust|fault|motor|sag|stress/i.test(summary)) return summary;
  return summary?.trim() || "worst-case gust/fault not encoded";
}

function gustFaultRank(id: string): number {
  if (id === "gust" || id === "motor" || id === "sag") return 2;
  return 1;
}

function shortStressName(id: string): string {
  if (id === "gust") return "gust";
  if (id === "motor") return "motor-loss";
  if (id === "sag") return "battery sag";
  if (id === "nominal") return "nominal";
  return id;
}

function clipTakeaway(text: string): string {
  const sentences = text
    .trim()
    .split(/(?<=\.)\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return sentences.slice(0, 2).join(" ") || text.trim();
}

function normalizeGrade(value: string | undefined): DigestGrade {
  if (value === "pass" || value === "warn" || value === "fail") return value;
  return "unknown";
}

function setText(doc: DigestDocument, id: string, value: string): void {
  const el = doc.getElementById(id);
  if (el) el.textContent = value;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
