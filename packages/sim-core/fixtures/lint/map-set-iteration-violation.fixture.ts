/**
 * SEEDED VIOLATION fixture for LINT-DET-ORDER / unordered Map+Set
 * iteration (WBS-002034 — the 4th of the 5 forbidden constructs).
 * Contains exactly TWO iteration violations (a Map for...of walk and a
 * Set .forEach walk). Never imported by product code; consumed by
 * scripts/test-lint-rules.mjs (eslint with ignore:false).
 */
export function seededMapIterationViolation(): number {
  const weightsById = new Map<number, number>();
  let total = 0;
  for (const pair of weightsById) {
    // LINT-DET-ORDER: Map iteration — insertion order is a hidden dependency
    total += pair[1] as number;
  }
  return total;
}

export function seededSetForEachViolation(): number {
  const seenTags = new Set<number>();
  let count = 0;
  seenTags.forEach((_value: number) => {
    // LINT-DET-ORDER: Set iteration via forEach
    count += 1;
  });
  return count;
}
