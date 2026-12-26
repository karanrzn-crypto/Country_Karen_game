/** APPROVED 20/20 (WBS-002034): nullish coalescing defaults on plain objects (view field reads). */
export function nullishDefaults(row: Readonly<Record<string, number | undefined>>): number {
  const first = row["a"] ?? 0;
  const second = row["b"] ?? 0;
  return first + second;
}
