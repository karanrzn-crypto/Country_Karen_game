/** APPROVED 03/20 (WBS-002034): Map used as a point-lookup index only — get/set/has/delete, never iterated. */
export function pointLookupTotal(caps: ReadonlyMap<string, number>, keys: readonly string[]): number {
  let total = 0;
  for (let i = 0; i < keys.length; i++) {
    const value = caps.get(keys[i] as string);
    if (value !== undefined) {
      total += value;
    }
  }
  return total;
}

export function pointLookupWriter(): Map<string, number> {
  const table = new Map<string, number>();
  table.set("a", 1);
  table.set("b", 2);
  if (table.has("a")) {
    table.delete("a");
  }
  return table;
}
