/** APPROVED 17/20 (WBS-002034): reduce with a NON-sum callback (object merge) — no +/* on the accumulator. */
export function reduceObjectMerge(pairs: readonly (readonly [string, number])[]): Record<string, number> {
  return pairs.reduce(
    (acc: Record<string, number>, pair: readonly [string, number]) => ({ ...acc, [pair[0]]: pair[1] }),
    {},
  );
}
