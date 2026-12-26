/** APPROVED 14/20 (WBS-002034): JSON encode/decode with fixed key order (serialisation pattern). */
export function jsonRoundTrip(row: Readonly<Record<string, number>>): number {
  const text = JSON.stringify(row);
  const parsed = JSON.parse(text) as Record<string, number>;
  return parsed["id"] ?? 0;
}
