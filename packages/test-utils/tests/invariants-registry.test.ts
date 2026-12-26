/**
 * @tst-id TC-0008
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT
 * @tst-requirement |P39.03|
 * @tst-wbs WBS-006028
 * @tst-owner TST
 * @tst-status active
 *
 * Named invariant registry (WBS-006028 acceptance): duplicate invariant name
 * rejected in 5 of 5 tests; registry loads 8 of 8 family stubs; 0 invariants
 * registered without an owner.
 */
import { describe, expect, it } from "vitest";
import {
  createInvariantRegistry,
  INVARIANT_FAMILIES,
  InvariantRegistryError,
} from "../src/index.ts";
import type { InvariantRecord } from "../src/index.ts";

function invariant(name: string, overrides: Partial<InvariantRecord> = {}): InvariantRecord {
  return {
    name,
    family: "budget-reconciles",
    owner: "ECO",
    cadence: "monthly",
    check: () => ({ ok: true, detail: "" }),
    ...overrides,
  };
}

describe("TC-0008 invariant registry (WBS-006028)", () => {
  it("duplicate invariant name rejected in 5 of 5 tests", () => {
    for (let i = 0; i < 5; i++) {
      const registry = createInvariantRegistry();
      registry.register(invariant(`inv-${i}`));
      expect(() => registry.register(invariant(`inv-${i}`))).toThrow(InvariantRegistryError);
      expect(registry.size).toBe(1);
    }
  });

  it("registry loads 8 of 8 family stubs from TST.003", () => {
    expect(INVARIANT_FAMILIES.length).toBe(8);
    const registry = createInvariantRegistry();
    const { registered, families } = registry.loadFamilyStubs();
    expect(registered).toBe(8);
    expect(families.length).toBe(8);
    expect(registry.size).toBe(8);
    // the 8 TST.003 families, by exact id:
    expect(families).toEqual([
      "no-negative-inventory",
      "no-double-count",
      "no-orphan-ownership",
      "budget-reconciles",
      "contract-no-overdelivery",
      "population-change-has-cause",
      "no-unit-teleport",
      "treaty-state-consistent",
    ]);
    // every stub carries owner + cadence (0 invariants without owner)
    for (const stub of registry.list()) {
      expect(stub.owner.length).toBeGreaterThan(0);
      expect(stub.cadence.length).toBeGreaterThan(0);
    }
  });

  it("0 invariants registered without an owner (and other validation)", () => {
    const registry = createInvariantRegistry();
    expect(() => registry.register(invariant("no-owner", { owner: "" }))).toThrow(InvariantRegistryError);
    expect(() => registry.register(invariant("unknown-family", { family: "no-bugs-ever" as InvariantRecord["family"] }))).toThrow(InvariantRegistryError);
    expect(() => registry.register(invariant("bad-cadence", { cadence: "whenever" as InvariantRecord["cadence"] }))).toThrow(InvariantRegistryError);
    expect(() => registry.register(invariant("no-check", { check: undefined as unknown as InvariantRecord["check"] }))).toThrow(InvariantRegistryError);
    expect(registry.size).toBe(0);
  });

  it("runAll executes every registered invariant and reports results", () => {
    const registry = createInvariantRegistry();
    registry.loadFamilyStubs();
    registry.register(invariant("custom-check", {
      check: (state) => ({ ok: state === "healthy", detail: state === "healthy" ? "" : "state is not healthy" }),
    }));
    const results = registry.runAll("healthy");
    expect(results.length).toBe(9);
    expect(results.every((r) => r.result.ok)).toBe(true);
    const failing = registry.runAll("broken");
    const custom = failing.find((r) => r.name === "custom-check");
    expect(custom?.result.ok).toBe(false);
    expect(custom?.result.detail).toContain("not healthy");
  });
});
