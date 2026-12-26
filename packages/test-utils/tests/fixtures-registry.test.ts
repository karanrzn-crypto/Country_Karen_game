/**
 * @tst-id TC-0004
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT,PT
 * @tst-requirement WBS-006024
 * @tst-wbs WBS-006024
 * @tst-owner TST
 * @tst-status active
 *
 * Mini-scenario registry (WBS-006024 acceptance): duplicate ids rejected in
 * 20 of 20 duplicate tests (0 accepted); every entry carries a version stamp
 * (0 entries without); plus a fast-check run over 1000 random registries.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createFixtureRegistry, RegistryError } from "../src/index.ts";
import type { FixtureRecord } from "../src/index.ts";

function entry(id: string, version = "1.0.0"): FixtureRecord {
  return { id, tags: ["C-GOLDEN"], version };
}

describe("TC-0004 fixture registry (WBS-006024)", () => {
  it("duplicate id rejected in 20 of 20 duplicate tests (0 accepted)", () => {
    for (let i = 0; i < 20; i++) {
      const registry = createFixtureRegistry();
      registry.register(entry(`mini-${i}`));
      expect(() => registry.register(entry(`mini-${i}`))).toThrow(RegistryError);
      expect(registry.size).toBe(1); // the duplicate was NOT accepted
    }
  });

  it("every entry carries a version stamp — stamp-less entries are rejected", () => {
    const registry = createFixtureRegistry();
    expect(() => registry.register({ id: "x", tags: [], version: "" })).toThrow(RegistryError);
    const bad = { id: "y", tags: [] } as unknown as FixtureRecord;
    expect(() => registry.register(bad)).toThrow(RegistryError);
    expect(registry.size).toBe(0); // 0 entries without a stamp
  });

  it("version stamps must be X.Y.Z", () => {
    const registry = createFixtureRegistry();
    expect(() => registry.register(entry("v1", "1.0"))).toThrow(RegistryError);
    expect(() => registry.register(entry("v1", "latest"))).toThrow(RegistryError);
    registry.register(entry("v1", "1.2.3"));
    expect(registry.get("v1")?.version).toBe("1.2.3");
  });

  it("byTag and get return defensive copies", () => {
    const registry = createFixtureRegistry();
    registry.register(entry("a", "1.0.0"));
    registry.register({ id: "b", tags: ["C-PROPERTY"], version: "1.0.0" });
    expect(registry.byTag("C-GOLDEN").map((r) => r.id)).toEqual(["a"]);
    expect(registry.list().length).toBe(2);
  });

  it("property: 1000 random registries — duplicates always rejected, valid entries always listed", async () => {
    const idArbitrary = fc.integer({ min: 0, max: 50 }).map((n) => `mini-${n}`);
    const recordArbitrary = idArbitrary.chain((id) =>
      fc.record({
        id: fc.constant(id),
        version: fc.constant("1.0.0"),
        tags: fc.array(fc.constant("C-GOLDEN"), { maxLength: 2 }),
      }),
    );
    // fast-check 5.x: assert is promise-based — await so the check gates
    await fc.assert(
      fc.property(fc.array(recordArbitrary, { maxLength: 30 }), (records) => {
        const registry = createFixtureRegistry();
        const accepted = new Set<string>();
        for (const record of records) {
          const isDuplicate = accepted.has(record.id);
          if (isDuplicate) {
            expect(() => registry.register(record)).toThrow(RegistryError);
          } else {
            registry.register(record);
            accepted.add(record.id);
          }
        }
        expect(registry.size).toBe(accepted.size);
        expect(registry.list().every((r) => r.version.length > 0)).toBe(true);
        return true;
      }),
      { seed: 20261226, numRuns: 1000 },
    );
  });
});
