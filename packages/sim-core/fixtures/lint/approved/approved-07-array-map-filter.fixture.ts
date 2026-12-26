/** APPROVED 07/20 (WBS-002034): Array.map / Array.filter / Array.forEach over plain arrays. */
export function mapFilterTotal(values: readonly number[]): number {
  const doubled = values.map((value: number) => value * 2);
  const positive = doubled.filter((value: number) => value > 0);
  let count = 0;
  positive.forEach((value: number) => {
    if (value > 100) {
      count += 1;
    }
  });
  return count;
}
