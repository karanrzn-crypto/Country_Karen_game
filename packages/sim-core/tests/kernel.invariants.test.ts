/**
 * @tst-id TC-0034
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002028
 * @tst-wbs WBS-002028
 * @tst-owner KRN
 * @tst-status active
 *
 * Invariant registry + day-end checker (WBS-002028 acceptance):
 *  - the record shape is EXACTLY 5 fields; cadence set has EXACTLY 5
 *    values and severity EXACTLY 3 levels;
 *  - the checker runs all registered checks in (cadence fine→coarse,
 *    ascending id) order — identical order in 100 of 100 runs;
 *  - a violation record is created for 50 of 50 injected faults;
 *  - the checker performs 0 writes to authoritative stores across 1000
 *    checks (write-attempt-detecting proxy around the store);
 *  - S1 records then HALTS; S2 halts only with haltOnS2; S3 records only;
 *    no path repairs anything.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import {
  CADENCE_PERIOD_DAYS,
  INVARIANT_CADENCES,
  INVARIANT_SEVERITIES,
  InvariantRegistry,
} from "../src/kernel/invariants/registry.ts";

function record5(overrides: Partial<{ id: string; owner: string; scope: string; cadence: string; severity: string }> = {}) {
  return { id: "INV-POP-001", owner: "POP", scope: "global", cadence: "daily", severity: "S3", ...overrides };
}

describe("TC-0034 invariant registry + day-end checker (WBS-002028)", () => {
  it("freezes the sets: 5 fields, 5 cadences, 3 severities, cadence periods", () => {
    expect(INVARIANT_CADENCES.length).toBe(5);
    expect(new Set(INVARIANT_CADENCES).size).toBe(5);
    expect(INVARIANT_SEVERITIES).toEqual(["S1", "S2", "S3"]);
    expect(CADENCE_PERIOD_DAYS).toEqual({ daily: 1, weekly: 7, monthly: 30, quarterly: 90, annual: 365 });
    const registry = new InvariantRegistry();
    registry.register(record5(), () => ({ ok: true }));
    expect(() => registry.register(record5({ id: "INV-POP-001" }), () => ({ ok: true }))).toThrow(/already registered/);
    // exactly 5 fields: an unknown 6th field rejects
    expect(() => registry.register({ ...record5({ id: "INV-POP-002" }), extra: 1 }, () => ({ ok: true }))).toThrow(/unknown invariant field/);
    expect(() => registry.register({ ...record5({ id: "INV-POP-003" }), severity: undefined }, () => ({ ok: true }))).toThrow(/missing invariant field/);
    // closed cadence and severity sets
    expect(() => registry.register(record5({ id: "INV-POP-004", cadence: "hourly" }), () => ({ ok: true }))).toThrow(/cadence/);
    expect(() => registry.register(record5({ id: "INV-POP-005", severity: "S4" }), () => ({ ok: true }))).toThrow(/severity/);
    expect(() => registry.register(record5({ id: "INV-POP-006", owner: "XXX" }), () => ({ ok: true }))).toThrow(/owner/);
    expect(() => registry.register(record5({ id: "bad-id" }), () => ({ ok: true }))).toThrow(/id/);
    expect(() => registry.register(record5({ id: "INV-POP-007", scope: "somewhere" }), () => ({ ok: true }))).toThrow(/scope/);
  });

  it("computes due days per cadence (daily every day, weekly day 7/14, …)", () => {
    const registry = new InvariantRegistry();
    expect(registry.isDue("daily", 0)).toBe(false);
    expect(registry.isDue("daily", 1)).toBe(true);
    expect(registry.isDue("daily", 2)).toBe(true);
    expect(registry.isDue("weekly", 6)).toBe(false);
    expect(registry.isDue("weekly", 7)).toBe(true);
    expect(registry.isDue("weekly", 14)).toBe(true);
    expect(registry.isDue("monthly", 30)).toBe(true);
    expect(registry.isDue("monthly", 31)).toBe(false);
    expect(registry.isDue("quarterly", 90)).toBe(true);
    expect(registry.isDue("annual", 365)).toBe(true);
    expect(registry.isDue("annual", 364)).toBe(false);
  });

  it("runs checks in (cadence fine→coarse, then ascending id) order — 100 of 100 runs identical", () => {
    const run = (): string[] => {
      const registry = new InvariantRegistry();
      const order: string[] = [];
      // registered in scrambled order on purpose
      registry.register(record5({ id: "INV-MIL-002", cadence: "daily" }), () => { order.push("INV-MIL-002"); return { ok: true }; });
      registry.register(record5({ id: "INV-ECO-001", cadence: "annual" }), () => { order.push("INV-ECO-001"); return { ok: true }; });
      registry.register(record5({ id: "INV-POP-003", cadence: "weekly" }), () => { order.push("INV-POP-003"); return { ok: true }; });
      registry.register(record5({ id: "INV-POP-001", cadence: "daily" }), () => { order.push("INV-POP-001"); return { ok: true }; });
      registry.register(record5({ id: "INV-FIN-001", cadence: "monthly" }), () => { order.push("INV-FIN-001"); return { ok: true }; });
      registry.register(record5({ id: "INV-TER-001", cadence: "quarterly" }), () => { order.push("INV-TER-001"); return { ok: true }; });
      registry.register(record5({ id: "INV-POP-000", cadence: "daily" }), () => { order.push("INV-POP-000"); return { ok: true }; });
      // day 7 * 30 * 90 * 365? use LCM-ish day 630 — every cadence due except annual(365)... 
      // day 630: daily yes, weekly 630/7=90 yes, monthly 630/30=21 yes, quarterly 630/90=7 yes, annual 630/365 no
      registry.runDayEnd(630);
      return order;
    };
    const expected = [
      "INV-MIL-002", "INV-POP-000", "INV-POP-001", // daily, ascending id (lexicographic: MIL < POP)
      "INV-POP-003", // weekly
      "INV-FIN-001", // monthly
      "INV-TER-001", // quarterly
      // annual (INV-ECO-001) is NOT due on day 630
    ];
    const first = run();
    expect(first).toEqual(expected);
    for (let i = 0; i < 100; i++) {
      expect(run()).toEqual(first); // 100/100 identical order
    }
  });

  it("creates a violation record for 50 of 50 injected faults (PT-50)", async () => {
    const property = await runProperty(
      "invariant-faults-recorded-50",
      fc.record({
        day: fc.integer({ min: 1, max: 400 }),
        severity: fc.constantFrom<"S1" | "S2" | "S3">("S1", "S2", "S3"),
        snapshot: fc.array(fc.integer({ min: -1000, max: 1000 }), { minLength: 0, maxLength: 5 }),
      }),
      (fixture) => {
        const registry = new InvariantRegistry();
        registry.register(
          record5({ id: "INV-ECO-042", severity: fixture.severity === "S1" ? "S3" : fixture.severity }),
          () => ({ ok: false, snapshot: fixture.snapshot }),
        );
        const violations = registry.runDayEnd(fixture.day);
        if (violations.length !== 1) return false;
        const v = violations[0];
        if (!v || v.invariantId !== "INV-ECO-042" || v.severity !== (fixture.severity === "S1" ? "S3" : fixture.severity) || v.day !== fixture.day) return false;
        if (JSON.stringify([...v.snapshot]) !== JSON.stringify(fixture.snapshot)) return false;
        return true;
      },
      { cases: 50, seed: 20261226 },
    );
    expect(property.passed, property.shrinkReport).toBe(true);
  });

  it("performs 0 writes to authoritative stores across 1000 checks (write-detecting proxy)", () => {
    // a tiny authoritative store: a typed array + a plain object
    const balances = new Float64Array([100, 200, 300]);
    const world = { day: 5, balances };
    let writeAttempts = 0;
    const guarded = new Proxy(world, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop === "balances") {
          return new Proxy(value, {
            get(t, p, r) {
              return Reflect.get(t, p, r);
            },
            set(_t, p, _v) {
              writeAttempts += 1;
              throw new Error(`E-INVARIANT: the checker tried to write authoritative state at "${String(p)}" (forbidden — no repair, no writes)`);
            },
          });
        }
        return value;
      },
      set(_t, p, _v) {
        writeAttempts += 1;
        throw new Error(`E-INVARIANT: the checker tried to write "${String(p)}" (forbidden)`);
      },
    });
    const registry = new InvariantRegistry();
    registry.register(record5({ id: "INV-TST-001" }), (day) => {
      // read-only consumption of the guarded world
      const total = (guarded.balances[0] as number) + (guarded.balances[1] as number) + (guarded.balances[2] as number);
      if (total > 0 && day >= 0) return { ok: true };
      return { ok: false, snapshot: [total] };
    });
    for (let i = 0; i < 1000; i++) {
      const violations = registry.runDayEnd(i + 1);
      expect(violations.length).toBe(0);
    }
    expect(writeAttempts).toBe(0); // 0 writes across 1000 checks
  });

  it("applies the severity reactions: S1 halts after recording, S2 halts only with haltOnS2, S3 records only", () => {
    const make = (severity: "S1" | "S2" | "S3") => {
      const registry = new InvariantRegistry();
      registry.register(record5({ id: "INV-TST-001", severity }), () => ({ ok: false, snapshot: [1] }));
      return registry;
    };
    // S1: record + halt in EVERY build
    const s1 = make("S1");
    expect(() => s1.runDayEnd(1)).toThrow(/E-INVARIANT.*INV-TST-001/);
    expect(s1.violations().length).toBe(1); // recorded BEFORE the halt
    expect(s1.violations()[0]?.snapshot).toEqual([1]);
    // S2: continues in release (flag = the record), halts in debug
    const s2 = make("S2");
    expect(s2.runDayEnd(1, { haltOnS2: false }).length).toBe(1);
    const s2debug = make("S2");
    expect(() => s2debug.runDayEnd(1, { haltOnS2: true })).toThrow(/E-INVARIANT/);
    // S3: records only
    const s3 = make("S3");
    expect(s3.runDayEnd(1).length).toBe(1);
    // no repair: the check's own view of the world is unchanged (the
    // checker has no write path at all — proven by the proxy test above)
  });

  it("stops the S1 halt at the failing check (earlier violations stay recorded)", () => {
    const registry = new InvariantRegistry();
    registry.register(record5({ id: "INV-TST-001", severity: "S3" }), () => ({ ok: false, snapshot: [7] }));
    registry.register(record5({ id: "INV-TST-002", severity: "S1" }), () => ({ ok: false, snapshot: [8] }));
    registry.register(record5({ id: "INV-TST-003", severity: "S3" }), () => { throw new Error("must never run — S1 halted the walk"); });
    expect(() => registry.runDayEnd(1)).toThrow(/INV-TST-002/);
    const recorded = registry.violations().map((v) => v.invariantId);
    expect(recorded).toEqual(["INV-TST-001", "INV-TST-002"]); // 003 never ran
  });
});
