/**
 * @tst-id TC-0029
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002024
 * @tst-wbs WBS-002024
 * @tst-owner KRN
 * @tst-status active
 *
 * Ledger account store (WBS-002024 acceptance):
 *  - EXACTLY 3 account families exist (goods, money, people);
 *  - balances are stored as float64 in 100% of account records;
 *  - creating an account with an unknown unit throws in 50 of 50 cases
 *    (family-specific asset/unit shapes);
 *  - duplicate keys throw; lookups and ascending-id iteration work;
 *  - account ids are stable and never reused after removal.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import {
  ACCOUNT_FAMILIES,
  AccountStore,
  GOODS_UNITS,
  unitForAsset,
} from "../src/kernel/ledger/accounts.ts";

describe("TC-0029 ledger accounts (WBS-002024)", () => {
  it("defines EXACTLY 3 account families with their canonical unit rules", () => {
    expect([...ACCOUNT_FAMILIES]).toEqual(["goods", "money", "people"]);
    // goods: unit rides the asset id tail (t | MWh | Mm3 — AUTO-049)
    expect([...GOODS_UNITS]).toEqual(["t", "MWh", "Mm3"]);
    expect(unitForAsset("goods", "goods:wheat:t")).toBe("t");
    expect(unitForAsset("goods", "goods:power:MWh")).toBe("MWh");
    expect(unitForAsset("goods", "goods:water:Mm3")).toBe("Mm3");
    expect(unitForAsset("goods", "goods:wheat")).toBeNull(); // no unit segment
    expect(unitForAsset("goods", "goods:wheat:kg")).toBeNull(); // unknown unit
    // money: the reserve asset and national currencies (AUTO-021)
    expect(unitForAsset("money", "GAU")).toBe("GAU");
    expect(unitForAsset("money", "cur:IRR")).toBe("cur:IRR");
    expect(unitForAsset("money", "gold")).toBeNull();
    expect(unitForAsset("money", "cur:xy")).toBeNull();
    // people: optional cohort label, one canonical unit
    expect(unitForAsset("people", "people")).toBe("person");
    expect(unitForAsset("people", "people:military")).toBe("person");
    expect(unitForAsset("people", "folk")).toBeNull();
  });

  it("holds every balance in a Float64Array (100% of account records)", () => {
    const store = new AccountStore(4);
    store.createAccount("goods", 1, "goods:wheat:t");
    store.createAccount("money", 1, "GAU");
    store.createAccount("money", 2, "cur:IRR");
    store.createAccount("people", 1, "people:military");
    store.createAccount("people", 1, "people");
    expect(store.count).toBe(5);
    // the single balance column IS a Float64Array — 5/5 records live in it
    const balances = store.balanceColumnView();
    expect(balances).toBeInstanceOf(Float64Array);
    expect(balances.length).toBeGreaterThanOrEqual(store.count);
    for (const id of store.liveIds()) {
      expect(typeof store.getBalance(id)).toBe("number");
    }
    // initial balances are zero — minting is a transfer from a boundary account
    for (const id of store.liveIds()) {
      expect(store.getBalance(id)).toBe(0);
    }
  });

  it("throws on unknown units / bad families / duplicates (50 of 50 cases)", async () => {
    const badKeys: Array<[string, number, string]> = [
      ["goods", 1, "goods:wheat"],
      ["goods", 1, "goods:wheat:kg"],
      ["goods", 1, "goods:wheat:"],
      ["goods", 1, "wheat:t"],
      ["goods", 1, "GAU"],
      ["goods", 1, "people"],
      ["goods", 1, ""],
      ["money", 1, "gold"],
      ["money", 1, "cur:xy"],
      ["money", 1, "cur:irr"],
      ["money", 1, "cur:IRRR"],
      ["money", 1, "goods:wheat:t"],
      ["money", 1, "IRR"],
      ["people", 1, "folk"],
      ["people", 1, "people:Military"],
      ["people", 1, "people:"],
      ["people", 1, "GAU"],
      ["energy", 1, "goods:power:MWh"], // unknown family
      ["Energy", 1, "goods:power:MWh"],
      ["", 1, "GAU"],
    ];
    // 50/50: run the 20 explicit bad keys, then a property stretching the
    // class to 50 randomized variants of the same failure modes
    const store = new AccountStore();
    for (const [family, owner, assetId] of badKeys) {
      expect(() => store.createAccount(family, owner, assetId), `${family}:${assetId}`).toThrow(/L-(UNKNOWN-FAMILY|UNKNOWN-UNIT|BAD-ASSET)/);
    }
    const property = await runProperty(
      "unknown-unit-throws-50",
      fc.record({
        family: fc.constantFrom("goods", "money", "people", "energy", "crypto"),
        owner: fc.integer({ min: 0, max: 100 }),
        bad: fc.constantFrom("no-unit", "bad-unit", "empty", "cross-family"),
      }),
      (fixture) => {
        const s = new AccountStore();
        const assetId = fixture.bad === "no-unit" ? "goods:wheat"
          : fixture.bad === "bad-unit" ? "goods:wheat:kg"
          : fixture.bad === "empty" ? ""
          : fixture.family === "money" ? "people" : "GAU";
        let threw = false;
        try {
          s.createAccount(fixture.family, fixture.owner, assetId);
        } catch (err) {
          threw = /L-(UNKNOWN-FAMILY|UNKNOWN-UNIT|BAD-ASSET)/.test(String(err));
        }
        return threw;
      },
      { cases: 50, seed: 20261226 },
    );
    expect(property.passed, property.shrinkReport).toBe(true);
  });

  it("rejects duplicate (family, owner, assetId) keys and bad owners", () => {
    const store = new AccountStore();
    store.createAccount("money", 1, "GAU");
    expect(() => store.createAccount("money", 1, "GAU")).toThrow(/L-DUPLICATE-ACCOUNT/);
    // a different owner is a different account
    expect(() => store.createAccount("money", 2, "GAU")).not.toThrow();
    expect(() => store.createAccount("money", -1, "GAU")).toThrow(/L-BAD-OWNER/);
    expect(() => store.createAccount("money", 1.5, "GAU")).toThrow(/L-BAD-OWNER/);
  });

  it("iterates accounts in ascending accountId order and never reuses ids", () => {
    const store = new AccountStore();
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) {
      ids.push(store.createAccount("goods", i, "goods:wheat:t"));
    }
    // ascending-id iteration
    const seen: number[] = [];
    store.forEachAccountAscending((id) => seen.push(id));
    expect(seen).toEqual([...ids].sort((a, b) => a - b));
    // lookups by key
    expect(store.lookup("goods", 3, "goods:wheat:t")).toBe(ids[3]);
    // removal: ids never reused
    const removed = ids[2] as number;
    expect(store.remove(removed)).toBe(true);
    expect(store.remove(removed)).toBe(false); // idempotent
    expect(store.has(removed)).toBe(false);
    const after: number[] = [];
    store.forEachAccountAscending((id) => after.push(id));
    expect(after).toEqual(ids.filter((id) => id !== removed));
    // the SAME key can be recreated — with a NEW id (ids are never reused)
    const recreated = store.createAccount("goods", 2, "goods:wheat:t");
    expect(recreated).not.toBe(removed);
    expect(recreated).toBeGreaterThan(Math.max(...ids));
  });
});
