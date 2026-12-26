/** APPROVED 16/20 (WBS-002034): nested for loops over row-major arrays (matrix walk). */
export function matrixWalk(matrix: readonly (readonly number[])[]): number {
  let total = 0;
  for (let row = 0; row < matrix.length; row++) {
    const cells = matrix[row] as readonly number[];
    for (let col = 0; col < cells.length; col++) {
      total += cells[col] as number;
    }
  }
  return total;
}
