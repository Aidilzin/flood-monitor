export interface Reading { t: number; v: number } // t = epoch ms

/**
 * Rise velocity in m/hr from the earliest and latest readings in the last 60-120 min.
 * Needs >= 2 distinct timestamps at least 15 min apart; otherwise null (never a guess).
 */
export function computeRiseRate(points: Reading[]): number | null {
  if (points.length < 2) return null;
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const last = sorted[sorted.length - 1]!;
  const inWindow = sorted.filter((p) => last.t - p.t <= 120 * 60_000);
  const first = inWindow[0]!;
  const spanMin = (last.t - first.t) / 60_000;
  if (spanMin < 15) return null;
  return Math.round(((last.v - first.v) / (spanMin / 60)) * 1000) / 1000;
}

/** Minutes until `danger` at the current rise rate; null unless rising, below danger and < 24 h away. */
export function estMinutesToDanger(level: number | null, danger: number | null, rate: number | null): number | null {
  if (level === null || danger === null || rate === null) return null;
  if (rate < 0.02 || level >= danger) return null;
  const mins = ((danger - level) / rate) * 60;
  return mins > 24 * 60 ? null : Math.round(mins);
}
