/** APPROVED 01/20 (WBS-002034): explicit indexed loop summation over a plain array. */
export function orderedLoopSum(values: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    total += values[i] as number;
  }
  return total;
}
