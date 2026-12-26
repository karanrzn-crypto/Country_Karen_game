/** APPROVED 18/20 (WBS-002034): deterministic Math methods (floor/min/max/sqrt/abs) are approved. */
export function pureMath(value: number): number {
  const clamped = Math.min(Math.max(value, 0), 1);
  return Math.floor(Math.sqrt(Math.abs(clamped)) * 1000);
}
