/** APPROVED 19/20 (WBS-002034): finite/integer guards (the value-validation pattern). */
export function numberGuards(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (Number.isInteger(value) && value >= 0) {
      return value;
    }
    return 0;
  }
  return 0;
}
