/**
 * @tst-id TC-0011
 * @tst-layer unit
 * @tst-class C-GOLDEN
 * @tst-evidence UT
 * @tst-requirement WBS-006032
 * @tst-wbs WBS-006032
 * @tst-owner TST
 * @tst-status active
 *
 * Flaky-test detection and quarantine (WBS-006032 acceptance): the tool
 * reruns a failing test 5 times and marks it flaky when pass and fail both
 * occur (1 of 1 synthetic cases); 10 of 10 quarantine entries carry an
 * owner and an expiry (0 without); deterministic classes are never
 * quarantined; the nightly policy rate (2% over 50 runs) classifies.
 */
import { describe, expect, it } from "vitest";
import {
  createQuarantineList,
  DETERMINISTIC_CLASSES,
  FLAKY_POLICY_THRESHOLD,
  FLAKY_POLICY_WINDOW,
  flakyRate,
  isFlakyByPolicy,
  QuarantineError,
  rerunAndClassify,
} from "../src/index.ts";
import type { QuarantineEntry, RunOutcome } from "../src/index.ts";

describe("TC-0011 flaky detection + quarantine (WBS-006032)", () => {
  it("rerun classification: mixed results are marked flaky (5 reruns, 1/1 synthetic case)", () => {
    // synthetic flaky test: fails every 3rd attempt — a deterministic
    // pattern standing in for the CI runner's rerun adapter
    const report = rerunAndClassify("TC-9001", (attempt) => (attempt % 3 === 0 ? "fail" : "pass"), 5);
    expect(report.outcomes).toEqual(["pass", "pass", "fail", "pass", "pass"]);
    expect(report.classification).toBe("flaky");
    expect(report.failureRate).toBeCloseTo(1 / 5);
    expect(report.logLine).toContain("verdict=flaky");
    expect(report.logLine).toContain("test=TC-9001");
  });

  it("always-failing rerun is NOT flaky (it is a red test); always-passing is not either", () => {
    const red = rerunAndClassify("TC-9002", () => "fail", 5);
    expect(red.classification).toBe("fail");
    expect(red.failureRate).toBe(1);
    const green = rerunAndClassify("TC-9003", () => "pass", 5);
    expect(green.classification).toBe("pass");
    expect(green.failureRate).toBe(0);
    expect(() => rerunAndClassify("TC-9004", () => "pass", 0)).toThrow(RangeError);
  });

  it("nightly policy rate: >2% over the last 50 runs is flaky by policy", () => {
    const window: RunOutcome[] = Array.from({ length: 50 }, (_, i) => (i === 42 ? "fail" : "pass"));
    expect(flakyRate(window)).toBeCloseTo(1 / 50);
    expect(isFlakyByPolicy(window)).toBe(false); // exactly 2% is NOT above the threshold
    const above: RunOutcome[] = Array.from({ length: 50 }, (_, i) => (i < 2 ? "fail" : "pass"));
    expect(flakyRate(above)).toBeCloseTo(2 / 50);
    expect(isFlakyByPolicy(above)).toBe(true); // 4% > 2%
    expect(isFlakyByPolicy([...window, "fail"])).toBe(true); // rate of the LAST 50 counts
    // a shorter window is not the policy's evidence
    expect(() => isFlakyByPolicy(window.slice(0, 10))).toThrow(RangeError);
    expect(FLAKY_POLICY_WINDOW).toBe(50);
    expect(FLAKY_POLICY_THRESHOLD).toBe(0.02);
  });

  it("10 of 10 quarantine entries carry an owner and an expiry (0 without)", () => {
    const list = createQuarantineList();
    const today = "2026-12-26";
    for (let i = 0; i < 10; i++) {
      const entry: QuarantineEntry = {
        testId: `TC-91${String(i).padStart(2, "0")}`,
        scenarioClass: i % 2 === 0 ? "C-AI" : "C-E2E",
        owner: `owner-${i}`,
        bugId: `BUG-20${i}`,
        expiresAt: "2026-12-29",
        reason: `statistical threshold near the boundary #${i}`,
      };
      const record = list.quarantine(entry, today);
      expect(record.owner).toBeTruthy();
      expect(record.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(record.entryHash).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(list.size).toBe(10);
    expect(list.active(today).length).toBe(10);
    expect(list.expired(today).length).toBe(0);
  });

  it("quarantine without owner / expiry / bug / reason is rejected with a named reason", () => {
    const list = createQuarantineList();
    const today = "2026-12-26";
    const base: QuarantineEntry = {
      testId: "TC-9200",
      scenarioClass: "C-AI",
      owner: "AIC",
      bugId: "BUG-001",
      expiresAt: "2026-12-30",
      reason: "AI goal-coherence metric noise",
    };
    expect(() => list.quarantine({ ...base, owner: "" }, today)).toThrowError(QuarantineError);
    let caught: unknown;
    try {
      list.quarantine({ ...base, owner: "" }, today);
    } catch (e) {
      caught = e;
    }
    expect((caught as QuarantineError).reason).toBe("missing-owner");
    expect(() => list.quarantine({ ...base, expiresAt: "" }, today)).toThrowError(/missing-expiry|bad-expiry/);
    expect(() => list.quarantine({ ...base, bugId: "" }, today)).toThrowError(QuarantineError);
    expect(() => list.quarantine({ ...base, reason: "" }, today)).toThrowError(QuarantineError);
    expect(list.size).toBe(0); // nothing was accepted
  });

  it("deterministic scenario classes are NEVER quarantined (AUTO-050)", () => {
    const list = createQuarantineList();
    for (const scenarioClass of DETERMINISTIC_CLASSES) {
      let reason = "";
      try {
        list.quarantine(
          { testId: `TC-93${scenarioClass}`, scenarioClass, owner: "TST", bugId: "BUG-002", expiresAt: "2026-12-28", reason: "attempted" },
          "2026-12-26",
        );
      } catch (e) {
        reason = (e as QuarantineError).reason;
      }
      expect(reason, `${scenarioClass} must be rejected`).toBe("deterministic-class");
    }
    expect(list.size).toBe(0);
  });

  it("horizon over 5 days, past expiry, unknown class and duplicates are rejected", () => {
    const list = createQuarantineList();
    const today = "2026-12-26";
    const base: QuarantineEntry = {
      testId: "TC-9400",
      scenarioClass: "C-LR",
      owner: "BAL",
      bugId: "BUG-003",
      expiresAt: "2026-12-28",
      reason: "soak variance on the nightly runner",
    };
    expect(() => list.quarantine({ ...base, expiresAt: "2027-01-15" }, today)).toThrowError(/horizon-too-long/);
    expect(() => list.quarantine({ ...base, expiresAt: "2026-12-20" }, today)).toThrowError(/bad-expiry/);
    expect(() => list.quarantine({ ...base, scenarioClass: "C-NOPE" as never }, today)).toThrowError(/unknown-class/);
    list.quarantine(base, today);
    expect(() => list.quarantine({ ...base, bugId: "BUG-004" }, today)).toThrowError(/duplicate/);
    expect(list.size).toBe(1);
  });

  it("expiry semantics: active before, expired on/after the expiry date", () => {
    const list = createQuarantineList();
    const entry: QuarantineEntry = {
      testId: "TC-9500",
      scenarioClass: "C-PERF",
      owner: "PRF",
      bugId: "BUG-005",
      expiresAt: "2026-12-29",
      reason: "runner timing jitter",
    };
    list.quarantine(entry, "2026-12-26");
    expect(list.isQuarantined("TC-9500", "2026-12-28")).toBe(true);
    expect(list.isQuarantined("TC-9500", "2026-12-29")).toBe(false); // on the expiry date it must be fixed or retired
    expect(list.expired("2026-12-30").map((r) => r.testId)).toEqual(["TC-9500"]);
    expect(list.active("2026-12-30").length).toBe(0);
  });
});
