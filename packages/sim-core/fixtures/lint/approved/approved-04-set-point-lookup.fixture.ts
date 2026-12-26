/** APPROVED 04/20 (WBS-002034): Set used for membership only — add/has/delete, never iterated. */
export function membershipFilter(ids: readonly number[], banned: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] as number;
    if (!banned.has(id)) {
      out.push(id);
    }
  }
  return out;
}

export function membershipWriter(values: readonly number[]): Set<number> {
  const seen = new Set<number>();
  for (let i = 0; i < values.length; i++) {
    seen.add(values[i] as number);
  }
  if (seen.has(0)) {
    seen.delete(0);
  }
  return seen;
}
