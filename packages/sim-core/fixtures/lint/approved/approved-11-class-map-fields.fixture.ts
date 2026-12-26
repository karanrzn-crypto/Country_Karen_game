/** APPROVED 11/20 (WBS-002034): class Map/Set fields used via this.x point lookups only. */
export class CapTable {
  private readonly caps = new Map<string, number>();
  private readonly seenKeys = new Set<string>();

  register(key: string, value: number): void {
    this.caps.set(key, value);
    this.seenKeys.add(key);
  }

  lookup(key: string): number {
    if (this.seenKeys.has(key)) {
      const value = this.caps.get(key);
      return value === undefined ? 0 : value;
    }
    return 0;
  }

  drop(key: string): void {
    this.caps.delete(key);
    this.seenKeys.delete(key);
  }
}
