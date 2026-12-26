/**
 * @tst-id TC-0014
 * @tst-layer unit
 * @tst-class C-GOLDEN
 * @tst-evidence UT
 * @tst-requirement WBS-006035
 * @tst-wbs WBS-006035
 * @tst-owner TST
 * @tst-status active
 *
 * Regression linkage checker (WBS-006035 acceptance): fails in 10 of 10
 * seeded missing-tag cases and passes in 10 of 10 linked cases
 * (0 misclassified); the three recorded exception categories pass WITH a
 * report entry (never silently); broken exception records are failures.
 */
import { describe, expect, it } from "vitest";
import { checkRegressionLinks, RegressionLinkError } from "../src/index.ts";
import type { CataloguedTest, ClosedBug } from "../src/index.ts";

describe("TC-0014 regression linkage (WBS-006035)", () => {
  it("fails in 10 of 10 seeded missing-tag cases (each closed bug without a test is reported)", () => {
    for (let i = 0; i < 10; i++) {
      const closedBugs: ClosedBug[] = [{ bugId: `BUG-10${i}` }];
      const tests: CataloguedTest[] = [
        { testId: "TC-1000", tags: ["BUG-9999"] }, // linked to a DIFFERENT bug
        { testId: "TC-1001", tags: [] },
      ];
      const report = checkRegressionLinks(closedBugs, tests);
      expect(report.ok, `case ${i} must fail`).toBe(false);
      expect(report.failures.length).toBe(1);
      expect(report.failures[0]).toMatchObject({ kind: "missing-test", bugId: `BUG-10${i}` });
      expect(report.failures[0]?.detail).toContain(`BUG-10${i}`);
      expect(report.logLine).toContain("verdict=FAIL");
    }
  });

  it("passes in 10 of 10 linked cases (0 misclassified)", () => {
    for (let i = 0; i < 10; i++) {
      const bugId = `BUG-20${i}`;
      const closedBugs: ClosedBug[] = [{ bugId }];
      const tests: CataloguedTest[] = [
        { testId: "TC-2000", tags: ["regression", bugId], file: `regression/${bugId}-budget-reconciles.test.ts` },
        { testId: "TC-2001", tags: ["OTHER-BUG"] },
      ];
      const report = checkRegressionLinks(closedBugs, tests);
      expect(report.ok, `case ${i} must pass`).toBe(true);
      expect(report.failures).toEqual([]);
      expect(report.linked).toEqual([{ bugId, testIds: ["TC-2000"] }]);
      expect(report.logLine).toContain("verdict=PASS");
    }
  });

  it("the three recorded exception categories pass — visibly, never silently", () => {
    const closedBugs: ClosedBug[] = [
      {
        bugId: "BUG-3001",
        exception: { category: "doc-only", reason: "typo in the TST design doc; no executable behaviour", approvedBy: "RV-TST" },
      },
      {
        bugId: "BUG-3002",
        exception: { category: "visual", reason: "icon tint drift (ART) — no state meaning; visual review with SS evidence", approvedBy: "RV-ART" },
      },
      {
        bugId: "BUG-3003",
        exception: { category: "deprecated", reason: "bug in the P02 spike runner deprecated by CHG-009 in the same phase", approvedBy: "RV-FND" },
      },
    ];
    const report = checkRegressionLinks(closedBugs, []);
    expect(report.ok).toBe(true);
    expect(report.excepted.length).toBe(3);
    expect(report.excepted.map((e) => e.category).sort()).toEqual(["deprecated", "doc-only", "visual"]);
    expect(report.linked).toEqual([]);
    expect(report.logLine).toContain("excepted=3");
  });

  it("broken exception records are failures with named kinds — zero categories without reason/approver", () => {
    const report = checkRegressionLinks(
      [
        { bugId: "BUG-4001", exception: { category: "nope" as never, reason: "r", approvedBy: "RV" } },
        { bugId: "BUG-4002", exception: { category: "doc-only", reason: "", approvedBy: "RV" } },
        { bugId: "BUG-4003", exception: { category: "visual", reason: "r", approvedBy: "" } },
      ],
      [],
    );
    expect(report.ok).toBe(false);
    expect(report.failures.map((f) => f.kind)).toEqual([
      "unknown-exception-category",
      "exception-without-reason",
      "exception-without-approver",
    ]);
  });

  it("a bug may link several tests; malformed inputs are rejected", () => {
    const report = checkRegressionLinks(
      [{ bugId: "BUG-5001" }],
      [
        { testId: "TC-5001", tags: ["BUG-5001"] },
        { testId: "TC-5002", tags: ["BUG-5001", "BUG-5002"] },
      ],
    );
    expect(report.linked[0]?.testIds).toEqual(["TC-5001", "TC-5002"]);
    expect(() => checkRegressionLinks([{ bugId: "" }], [])).toThrow(RegressionLinkError);
    expect(() => checkRegressionLinks([{ bugId: "A" }, { bugId: "A" }], [])).toThrow(/duplicate/);
  });
});
