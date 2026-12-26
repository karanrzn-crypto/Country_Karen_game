/** APPROVED 15/20 (WBS-002034): while loop with an index cursor over a plain array. */
export function whileCursorWalk(values: readonly number[]): number {
  let total = 0;
  let cursor = 0;
  while (cursor < values.length) {
    total += values[cursor] as number;
    cursor += 1;
  }
  return total;
}
