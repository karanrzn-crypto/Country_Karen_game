/** APPROVED 06/20 (WBS-002034): for...of over Object.keys of a plain object (fixed declared key order). */
export function objectKeysWalk(row: Readonly<Record<string, number>>): number {
  let total = 0;
  for (const key of Object.keys(row)) {
    total += row[key] as number;
  }
  return total;
}
