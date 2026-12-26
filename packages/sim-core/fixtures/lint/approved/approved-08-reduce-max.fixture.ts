/** APPROVED 08/20 (WBS-002034): reduce with a NON-sum/product callback (max) — order-independent. */
export function reduceMax(values: readonly number[]): number {
  return values.reduce((acc: number, value: number) => Math.max(acc, value), Number.NEGATIVE_INFINITY);
}
