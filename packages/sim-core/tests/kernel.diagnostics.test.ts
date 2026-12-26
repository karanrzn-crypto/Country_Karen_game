/**
 * @tst-id TC-0038
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-002032
 * @tst-wbs WBS-002032
 * @tst-owner KRN
 * @tst-status active
 *
 * Structured diagnostics log and explanation records (WBS-002032
 * acceptance):
 *  - the ring buffer holds AT MOST its cap (10000 in the acceptance
 *    configuration) and drops the OLDEST record in 100% of overflow
 *    pushes;
 *  - explanation records contain AT MOST 5 top factors (more is a
 *    corrupt record — E-CORRUPT);
 *  - the log-record schema has 0 wall-clock fields (exact frozen key
 *    list, game-day stamp only — wall time is appended outside sim-core,
 *    AUTO-061);
 *  - one bounded ring buffer PER DOMAIN, with per-day seq numbering and
 *    the deterministic per-day per-category sampling cap.
 */
import { describe, expect, it } from "vitest";
import {
  DiagnosticsLog,
  EXPLANATION_RECORD_KEYS,
  LOG_LEVELS,
  LOG_RECORD_KEYS,
  MAX_ALTERNATIVES,
  MAX_TOP_FACTORS,
  RingBuffer,
  serialiseLogRecord,
} from "../src/kernel/diagnostics/log.ts";
import { DEFAULT_KERNEL_TUNABLES } from "../src/kernel/tunables.ts";
import type { KernelTunables } from "../src/kernel/tunables.ts";
import { CorruptInputError } from "../src/kernel/errors/taxonomy.ts";

function tunablesWith(overrides: Partial<KernelTunables>): KernelTunables {
  return { ...DEFAULT_KERNEL_TUNABLES, ...overrides };
}

describe("TC-0038 diagnostics log (WBS-002032)", () => {
  it("the ring buffer drops the OLDEST record on overflow — 100% of pushes past the cap", () => {
    const ring = new RingBuffer(3);
    const push = (day: number, code: string) =>
      ring.push(Object.freeze({ day, seq: 0, level: "info" as const, systemCode: "KRN", category: "test.case", entityRef: "", code, data: "" }));
    push(1, "A");
    push(1, "B");
    push(1, "C");
    expect(ring.size).toBe(3);
    push(1, "D"); // overflow — A (oldest) must drop
    expect(ring.size).toBe(3);
    expect(ring.dropped).toBe(1);
    expect(ring.records().map((r) => r.code)).toEqual(["B", "C", "D"]);
    push(1, "E");
    push(1, "F");
    expect(ring.size).toBe(3);
    expect(ring.dropped).toBe(3);
    expect(ring.records().map((r) => r.code)).toEqual(["D", "E", "F"]);
  });

  it("holds AT MOST 10000 records per domain — 10500 pushes keep the last 10000 (acceptance config)", () => {
    const log = new DiagnosticsLog(tunablesWith({ diagnosticsBufferCap: 10000, diagnosticsDailySampleCap: 20000 }));
    for (let i = 0; i < 10500; i++) {
      log.push({ day: 1, level: "info", systemCode: "KRN", category: "loop.push", entityRef: "", code: "TEST-PUSH", data: String(i) });
    }
    expect(log.size("KRN")).toBe(10000);
    expect(log.dropped("KRN")).toBe(500);
    const records = log.records("KRN");
    expect(records.length).toBe(10000);
    // the OLDEST 500 are gone — the first survivor is push #500
    expect((records[0] as { data: string }).data).toBe("500");
    expect((records[9999] as { data: string }).data).toBe("10499");
    expect((records[499] as { data: string }).data).toBe("999");
  });

  it("one ring buffer PER domain — domains do not share capacity or records", () => {
    const log = new DiagnosticsLog(tunablesWith({ diagnosticsBufferCap: 4 }));
    for (let i = 0; i < 6; i++) {
      log.push({ day: 1, level: "info", systemCode: "KRN", category: "a.b", entityRef: "", code: "K-ONE", data: "" });
      log.push({ day: 1, level: "warn", systemCode: "ECO", category: "a.b", entityRef: "", code: "E-ONE", data: "" });
    }
    expect(log.size("KRN")).toBe(4);
    expect(log.size("ECO")).toBe(4);
    expect(log.records("KRN").every((r) => r.code === "K-ONE")).toBe(true);
    expect(log.records("ECO").every((r) => r.code === "E-ONE")).toBe(true);
    expect(log.activeDomains()).toEqual(["KRN", "ECO"]); // SYSTEM_CODES order, never Map order
    expect(log.records("TIM")).toEqual([]);
  });

  it("log records: exact frozen key list, 0 wall-clock fields, game-day integer stamp", () => {
    const log = new DiagnosticsLog(tunablesWith({ diagnosticsBufferCap: 10000 }));
    const record = log.push({ day: 12, level: "error", systemCode: "MIL", category: "invariant.violation", entityRef: "formation:17", code: "INV-S1-STOP", data: "drift 2e-9" });
    if (record === null) throw new Error("record must not be sampled out");
    // EXACT frozen schema — nothing more, nothing less; no wall-clock key
    expect(Object.keys(record)).toEqual([...LOG_RECORD_KEYS]);
    for (const key of Object.keys(record)) {
      expect(/wall|clock|timestamp|iso|date/i.test(key)).toBe(false);
    }
    // every value is a number or a string — no Date instance anywhere
    for (const value of Object.values(record)) {
      expect(["number", "string"].includes(typeof value)).toBe(true);
    }
    expect(record.day).toBe(12);
    expect(Number.isInteger(record.day)).toBe(true);
    expect(record.seq).toBe(0);
    // per-day per-domain seq numbering
    const second = log.push({ day: 12, level: "info", systemCode: "MIL", category: "a.b", code: "X-ONE", entityRef: "", data: "" });
    expect(second?.seq).toBe(1);
    const otherDomain = log.push({ day: 12, level: "info", systemCode: "TEC", category: "a.b", code: "X-ONE", entityRef: "", data: "" });
    expect(otherDomain?.seq).toBe(0); // per-Domain counter
    const nextDay = log.push({ day: 13, level: "info", systemCode: "MIL", category: "a.b", code: "X-ONE", entityRef: "", data: "" });
    expect(nextDay?.seq).toBe(0); // seq resets within the new day
  });

  it("log levels are exactly 3; level, systemCode, category and code are validated (E-CORRUPT)", () => {
    const log = new DiagnosticsLog(tunablesWith({ diagnosticsBufferCap: 10000 }));
    expect(LOG_LEVELS).toEqual(["info", "warn", "error"]);
    expect(() =>
      log.push({ day: 1, level: "verbose" as "info", systemCode: "KRN", category: "a.b", code: "X-ONE", entityRef: "", data: "" }),
    ).toThrow(CorruptInputError);
    expect(() =>
      log.push({ day: 1, level: "info", systemCode: "XXX", category: "a.b", code: "X-ONE", entityRef: "", data: "" }),
    ).toThrow(/E-DIAG-SYSTEM/);
    expect(() =>
      log.push({ day: 1, level: "info", systemCode: "KRN", category: "Bad Key", code: "X-ONE", entityRef: "", data: "" }),
    ).toThrow(/E-DIAG-CATEGORY/);
    expect(() =>
      log.push({ day: 1, level: "info", systemCode: "KRN", category: "a.b", code: "lower", entityRef: "", data: "" }),
    ).toThrow(/E-DIAG-CODE/);
    expect(() =>
      log.push({ day: -1, level: "info", systemCode: "KRN", category: "a.b", code: "X-ONE", entityRef: "", data: "" }),
    ).toThrow(/E-DIAG-DAY/);
    // records never move backwards in time
    log.push({ day: 5, level: "info", systemCode: "KRN", category: "a.b", code: "X-ONE", entityRef: "", data: "" });
    expect(() =>
      log.push({ day: 4, level: "info", systemCode: "KRN", category: "a.b", code: "X-ONE", entityRef: "", data: "" }),
    ).toThrow(/E-DIAG-DAY-BACKWARD/);
  });

  it("explanation records: AT MOST 5 top factors — more is rejected; the record shape is frozen", () => {
    const log = new DiagnosticsLog(tunablesWith({ diagnosticsBufferCap: 10000 }));
    const factor = (i: number) => ({ key: `factor.${i}`, weight: 0.5, value: 10 * i });
    const five = log.explanation({
      decisionRef: "dec:1041",
      topFactors: [factor(1), factor(2), factor(3), factor(4), factor(5)],
      alternatives: [
        { label: "hold position", score: 0.42, rejectedBecause: "supplies cut" },
        { label: "retreat", score: 0.31, rejectedBecause: "road mined" },
      ],
      expectedOutcome: "front holds 30 days",
      causeRef: "evt:9007",
    });
    expect(five.topFactors.length).toBe(5);
    expect(Object.keys(five)).toEqual([...EXPLANATION_RECORD_KEYS]);
    expect(Object.isFrozen(five)).toBe(true);
    expect(Object.isFrozen(five.topFactors)).toBe(true);
    // 6 factors is a corrupt record
    expect(() =>
      log.explanation({
        decisionRef: "dec:1042",
        topFactors: [factor(1), factor(2), factor(3), factor(4), factor(5), factor(6)],
        alternatives: [],
        expectedOutcome: "x",
        causeRef: "",
      }),
    ).toThrow(/E-DIAG-EXPLAIN-FACTORS/);
    expect(MAX_TOP_FACTORS).toBe(5);
    expect(MAX_ALTERNATIVES).toBe(32);
    // empty factor list is also corrupt (1..5)
    expect(() =>
      log.explanation({ decisionRef: "dec:1043", topFactors: [], alternatives: [], expectedOutcome: "x", causeRef: "" }),
    ).toThrow(/E-DIAG-EXPLAIN-FACTORS/);
    // unknown fields are rejected (frozen shape)
    expect(() =>
      log.explanation({ decisionRef: "d", topFactors: [factor(1)], alternatives: [], expectedOutcome: "x", causeRef: "", extra: 1 }),
    ).toThrow(/E-DIAG-EXPLAIN-FIELD/);
  });

  it("per-day per-category sampling cap: first-N-kept, deterministic, seq consumed only by stored records", () => {
    const log = new DiagnosticsLog(
      tunablesWith({ diagnosticsBufferCap: 10000, diagnosticsDailySampleCap: 3 }),
    );
    const stored: number[] = [];
    for (let i = 0; i < 6; i++) {
      const record = log.push({ day: 1, level: "info", systemCode: "KRN", category: "hot.path", entityRef: "", code: "HOT-EVENT", data: String(i) });
      if (record !== null) stored.push(record.seq);
    }
    expect(stored).toEqual([0, 1, 2]); // first 3 kept
    expect(log.samplingDropped).toBe(3);
    expect(log.size("KRN")).toBe(3);
    // another category on the same day is unaffected
    const other = log.push({ day: 1, level: "info", systemCode: "KRN", category: "cold.path", entityRef: "", code: "COLD-EVENT", data: "" });
    expect(other?.seq).toBe(3);
    // the next day resets the category counters
    const nextDay = log.push({ day: 2, level: "info", systemCode: "KRN", category: "hot.path", entityRef: "", code: "HOT-EVENT", data: "" });
    expect(nextDay?.seq).toBe(0);
    expect(nextDay?.day).toBe(2);
  });

  it("serialiseLogRecord: fixed key order — byte-identical across runs", () => {
    const log = new DiagnosticsLog(tunablesWith({ diagnosticsBufferCap: 10000 }));
    const a = log.push({ day: 3, level: "warn", systemCode: "FIN", category: "transfer.blocked", entityRef: "account:9", code: "X-BLOCK", data: "insufficient" });
    if (a === null) throw new Error("record must not be sampled out");
    const text = serialiseLogRecord(a);
    expect(text).toBe('{"day":3,"seq":0,"level":"warn","systemCode":"FIN","category":"transfer.blocked","entityRef":"account:9","code":"X-BLOCK","data":"insufficient"}');
    expect(serialiseLogRecord(JSON.parse(text) as typeof a)).toBe(text); // round-trip stable
  });
});
