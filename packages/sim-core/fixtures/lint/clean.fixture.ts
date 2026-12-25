/**
 * CLEAN fixture (WBS-001044 acceptance): valid sim-core-style code with zero
 * lint errors — proves no false positives from the determinism rules.
 */
export function cleanDeterministicStep(previousValue: number, delta: number): number {
  return previousValue + delta;
}
