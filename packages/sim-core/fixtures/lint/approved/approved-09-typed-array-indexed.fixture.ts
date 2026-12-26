/** APPROVED 09/20 (WBS-002034): typed-array indexed walk with .length (the store column pattern). */
export function typedArrayWalk(column: Float64Array): number {
  let total = 0;
  for (let dense = 0; dense < column.length; dense++) {
    total += column[dense] as number;
  }
  return total;
}
