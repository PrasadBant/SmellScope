/**
 * Number presentation for scientific results.
 *
 * One rule everywhere: a value that was not measured (null, undefined, NaN) is shown as a missing marker, never as
 * 0, NaN, "undefined" or a thrown TypeError. Callers choose the marker ("N/A" for a metric that could not be
 * computed, "—" inside dense tables).
 */
export type Maybe = number | null | undefined;

export const isMeasured = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function fmtNum(v: Maybe, digits = 2, missing = "N/A"): string {
  return isMeasured(v) ? v.toFixed(digits) : missing;
}

/** A fraction in [0, 1] as a percentage: 0.1234 -> "12.3%". */
export function fmtPct(v: Maybe, digits = 1, missing = "N/A"): string {
  return isMeasured(v) ? `${(v * 100).toFixed(digits)}%` : missing;
}

/** A signed fraction difference in percentage points: 0.0123 -> "+1.23 pts". */
export function fmtSignedPoints(v: Maybe, digits = 2, missing = "N/A"): string {
  return isMeasured(v) ? `${v >= 0 ? "+" : ""}${(v * 100).toFixed(digits)} pts` : missing;
}
