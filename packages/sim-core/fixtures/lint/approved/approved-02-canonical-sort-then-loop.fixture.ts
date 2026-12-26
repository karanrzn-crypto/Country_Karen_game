/** APPROVED 02/20 (WBS-002034): canonical (value, id) sort, THEN the explicit loop — the modifiers pattern. */
export interface Contribution {
  readonly value: number;
  readonly id: number;
}

export function canonicalOrderTotal(contributions: readonly Contribution[]): number {
  const sorted = contributions.slice().sort((a: Contribution, b: Contribution) =>
    a.value < b.value ? -1 : a.value > b.value ? 1 : a.id < b.id ? -1 : 1,
  );
  let total = 0;
  for (let i = 0; i < sorted.length; i++) {
    total += (sorted[i] as Contribution).value;
  }
  return total;
}
