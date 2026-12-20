import type { CadAnalysis } from "../cad/types";
import { buildVerdict, type DesignVerdict, type VerdictGrade } from "./verdict";

export interface RevisionMetrics {
  source: string;
  massKg: number;
  hoverTwr: number;
  loadedStaticMarginPct: number | null;
  emptyStaticMarginPct: number | null;
  minPropAirframeClearanceM: number | null;
  pusherGroundClearanceM: number | null;
  gustCeilingMs: number | null;
  batterySagCeiling: number | null;
  stressScore: string;
  stressPassing: number | null;
  verdict: VerdictGrade;
}

export interface CompareRow {
  metric: string;
  unit: string;
  a: string;
  b: string;
  delta: string;
  change: "improved" | "regressed" | "unchanged";
}

export interface CompareReport {
  a: RevisionMetrics;
  b: RevisionMetrics;
  rows: CompareRow[];
  improved: string[];
  regressed: string[];
  unchanged: string[];
  verdictA: DesignVerdict;
  verdictB: DesignVerdict;
}

const EPS = {
  massKg: 0.02,
  hoverTwr: 0.02,
  marginPct: 0.3,
  clearanceM: 0.002,
  gustMs: 0.15,
  sag: 0.01,
};

export function compareRevisions(cadA: CadAnalysis, cadB: CadAnalysis): CompareReport {
  const verdictA = buildVerdict(cadA, { includeEnvelope: true, includeStress: true, envelopeIterations: 5 });
  const verdictB = buildVerdict(cadB, { includeEnvelope: true, includeStress: true, envelopeIterations: 5 });
  const a = metricsFrom(cadA, verdictA);
  const b = metricsFrom(cadB, verdictB);
  const rows: CompareRow[] = [
    numericRow("mass", "kg", a.massKg, b.massKg, EPS.massKg, "lower"),
    numericRow("hover T/W", "×", a.hoverTwr, b.hoverTwr, EPS.hoverTwr, "higher"),
    numericRow("loaded static pitch margin", "% MAC", a.loadedStaticMarginPct, b.loadedStaticMarginPct, EPS.marginPct, "margin"),
    numericRow("empty static pitch margin", "% MAC", a.emptyStaticMarginPct, b.emptyStaticMarginPct, EPS.marginPct, "margin"),
    numericRow("min prop-to-airframe clearance", "m", a.minPropAirframeClearanceM, b.minPropAirframeClearanceM, EPS.clearanceM, "higher"),
    numericRow("pusher ground clearance", "m", a.pusherGroundClearanceM, b.pusherGroundClearanceM, EPS.clearanceM, "higher"),
    numericRow("gust ceiling", "m/s", a.gustCeilingMs, b.gustCeilingMs, EPS.gustMs, "higher"),
    numericRow("battery sag ceiling", "fraction", a.batterySagCeiling, b.batterySagCeiling, EPS.sag, "higher"),
    numericRow("stress suite score", "X/4", a.stressPassing, b.stressPassing, 0, "higher", a.stressScore, b.stressScore),
    verdictRow(a.verdict, b.verdict),
  ];
  return {
    a,
    b,
    rows,
    improved: rows.filter((row) => row.change === "improved").map((row) => row.metric),
    regressed: rows.filter((row) => row.change === "regressed").map((row) => row.metric),
    unchanged: rows.filter((row) => row.change === "unchanged").map((row) => row.metric),
    verdictA,
    verdictB,
  };
}

export function compareMarkdown(report: CompareReport): string {
  const header = `| Metric | Rev A | Rev B | Δ | Change |\n| --- | --- | --- | --- | --- |`;
  const body = report.rows
    .map((row) => `| ${row.metric} | ${row.a} | ${row.b} | ${row.delta} | ${row.change} |`)
    .join("\n");
  return [
    "# CAD revision comparison",
    "",
    `A: ${report.a.source}`,
    `B: ${report.b.source}`,
    "",
    header,
    body,
    "",
    `Improved: ${report.improved.join(", ") || "(none)"}`,
    `Regressed: ${report.regressed.join(", ") || "(none)"}`,
    `Unchanged: ${report.unchanged.join(", ") || "(none)"}`,
    "",
  ].join("\n");
}

function metricsFrom(cad: CadAnalysis, verdict: DesignVerdict): RevisionMetrics {
  const gust = verdict.envelope?.axes.find((axis) => axis.axis === "gustMs");
  const sag = verdict.envelope?.axes.find((axis) => axis.axis === "batterySag");
  return {
    source: cad.source,
    massKg: cad.assembly.massKg,
    hoverTwr: verdict.hoverTwr,
    loadedStaticMarginPct: verdict.stability?.applicable ? verdict.stability.loadedStaticMarginPct : null,
    emptyStaticMarginPct: verdict.stability?.applicable ? verdict.stability.emptyStaticMarginPct : null,
    minPropAirframeClearanceM: verdict.clearance?.minPropAirframeClearanceM ?? null,
    pusherGroundClearanceM: verdict.clearance?.pusherGroundClearanceM ?? null,
    gustCeilingMs: gust?.furthestValue ?? null,
    batterySagCeiling: sag?.furthestValue ?? null,
    stressScore: verdict.stress ? `${verdict.stress.passingTests}/4` : "n/a",
    stressPassing: verdict.stress?.passingTests ?? null,
    verdict: verdict.verdict,
  };
}

function numericRow(
  metric: string,
  unit: string,
  a: number | null,
  b: number | null,
  eps: number,
  sense: "higher" | "lower" | "margin",
  aLabel?: string,
  bLabel?: string,
): CompareRow {
  const aText = aLabel ?? formatMaybe(a, unit);
  const bText = bLabel ?? formatMaybe(b, unit);
  if (a === null && b === null) {
    return { metric, unit, a: aText, b: bText, delta: "n/a", change: "unchanged" };
  }
  if (a === null || b === null) {
    return { metric, unit, a: aText, b: bText, delta: "n/a", change: "unchanged" };
  }
  const delta = b - a;
  const deltaText = `${delta >= 0 ? "+" : ""}${delta.toFixed(unit === "m" || unit === "fraction" ? 3 : 2)} ${unit}`;
  if (Math.abs(delta) <= eps) {
    return { metric, unit, a: aText, b: bText, delta: deltaText, change: "unchanged" };
  }
  const change: CompareRow["change"] =
    sense === "higher" ? (delta > 0 ? "improved" : "regressed") : sense === "lower" ? (delta < 0 ? "improved" : "regressed") : marginChange(a, b);
  return { metric, unit, a: aText, b: bText, delta: deltaText, change };
}

function marginChange(a: number, b: number): CompareRow["change"] {
  const score = (value: number) => {
    if (value <= 0) return value - 10;
    if (value < 5) return value;
    if (value > 35) return 35 - (value - 35);
    const mid = 15;
    return 20 - Math.abs(value - mid);
  };
  const delta = score(b) - score(a);
  if (Math.abs(delta) < 0.3) return "unchanged";
  return delta > 0 ? "improved" : "regressed";
}

function verdictRow(a: VerdictGrade, b: VerdictGrade): CompareRow {
  const rank = { fail: 0, warn: 1, pass: 2 };
  const delta = rank[b] - rank[a];
  return {
    metric: "overall verdict",
    unit: "",
    a,
    b,
    delta: delta === 0 ? "0" : delta > 0 ? "better" : "worse",
    change: delta === 0 ? "unchanged" : delta > 0 ? "improved" : "regressed",
  };
}

function formatMaybe(value: number | null, unit: string): string {
  if (value === null) return "n/a";
  if (unit === "X/4") return `${value}/4`;
  const digits = unit === "m" || unit === "fraction" ? 3 : 2;
  return `${value.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
}
