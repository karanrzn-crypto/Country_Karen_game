/** APPROVED 10/20 (WBS-002034): ascending stable-id walk via a sorted ids array + dense lookup. */
export function ascendingIdWalk(ids: Uint32Array, lookup: (id: number) => number | undefined): number {
  let total = 0;
  for (let i = 0; i < ids.length; i++) {
    const dense = lookup(ids[i] as number);
    if (dense !== undefined) {
      total += dense;
    }
  }
  return total;
}
