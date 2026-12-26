/** APPROVED 12/20 (WBS-002034): explicit ordered multiplication loop (the multiplier pipeline). */
export function orderedProductLoop(factors: readonly number[]): number {
  let product = 1;
  for (let i = 0; i < factors.length; i++) {
    product *= factors[i] as number;
  }
  return product;
}
