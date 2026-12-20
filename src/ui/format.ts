export function formatMetric(value: number | null, digits = 2, suffix = ""): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toFixed(digits)}${suffix}`;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}
