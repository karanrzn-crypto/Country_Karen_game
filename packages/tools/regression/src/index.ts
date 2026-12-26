/**
 * packages/tools/regression/src/index.ts — regression linkage checker for
 * fixed bug ids (WBS-006035; policy from TST#regression-policy, decisions
 * AUTO-006/AUTO-059, requirement P39.09).
 *
 * Rule under check: EVERY closed bug must have at least one regression test
 * tagged with its bug id (naming convention `regression/<BUG-ID>-<slug>`,
 * proposed ASM-TST-12 — the catalogue carries the bug id as a test tag).
 * A closed bug without a linked test AND without a recorded exception is a
 * FAILURE of the check — it blocks the RC checklist in M13.
 *
 * Exception categories (each needs a recorded reason and an approved RV —
 * zero categories without reason, per the policy table):
 *   - doc-only:    purely documentary bug, no executable behaviour
 *   - visual:      visual-asset bug without state meaning (ART)
 *   - deprecated:  bug in a tool deprecated by a CHG record in the same phase
 *
 * The checker does NOT judge whether a linked test actually exercises the
 * fix (fail-before/pass-after proof) — that is the reviewer's job (RV).
 *
 * Dev-only leaf (ADR-0002 amendment): no workspace dependencies.
 */

/** The three recorded exception categories of TST#regression-policy. */
export const EXCEPTION_CATEGORIES = ["doc-only", "visual", "deprecated"] as const;

export type ExceptionCategory = (typeof EXCEPTION_CATEGORIES)[number];

/** A closed/fixed bug row (from the tracker). */
export interface ClosedBug {
  /** Bug id, e.g. "BUG-0042". */
  bugId: string;
  /** Recorded exception, if any (category + approving reviewer). */
  exception?: {
    category: ExceptionCategory;
    /** Reason recorded for the exception (mandatory). */
    reason: string;
    /** Approving independent reviewer (RV) — must differ from the implementer. */
    approvedBy: string;
  };
}

/** A test row (catalogue shape: id + tags). */
export interface CataloguedTest {
  /** Test id, e.g. "TC-0101". */
  testId: string;
  /** Tags — regression tests carry their bug id as a tag. */
  tags: readonly string[];
  /** Optional file name for orientation in the report. */
  file?: string;
}

/** Named failure kinds — one per detected defect, never silent. */
export type LinkFailureKind =
  | "missing-test"      // closed bug with no test tagged with its id
  | "exception-without-reason"
  | "exception-without-approver"
  | "unknown-exception-category";

export interface LinkFailure {
  kind: LinkFailureKind;
  bugId: string;
  detail: string;
}

export interface LinkReport {
  /** ok === false when any closed bug lacks a linked test or has a bad exception record. */
  ok: boolean;
  /** Bugs with a properly linked regression test. */
  linked: { bugId: string; testIds: string[] }[];
  /** Bugs accepted via a recorded, approved exception (never silent). */
  excepted: { bugId: string; category: ExceptionCategory; approvedBy: string }[];
  failures: LinkFailure[];
  /** One structured log line (LG evidence trail). */
  logLine: string;
}

export class RegressionLinkError extends Error {
  constructor(message: string) {
    super(`RegressionLinkError: ${message}`);
    this.name = "RegressionLinkError";
  }
}

/**
 * Check the regression links: every closed bug must have a test tagged
 * with its bug id (or a recorded, approved exception). Failures are
 * reported with named kinds; the checker never throws for a missing link
 * (that is a REPORTED failure, not a crash).
 */
export function checkRegressionLinks(closedBugs: readonly ClosedBug[], tests: readonly CataloguedTest[]): LinkReport {
  const failures: LinkFailure[] = [];
  const linked: LinkReport["linked"] = [];
  const excepted: LinkReport["excepted"] = [];

  const seenBugs = new Set<string>();
  for (const bug of closedBugs) {
    if (!bug.bugId || typeof bug.bugId !== "string") {
      throw new RegressionLinkError("every closed bug needs a bugId");
    }
    if (seenBugs.has(bug.bugId)) {
      throw new RegressionLinkError(`duplicate closed bug id "${bug.bugId}"`);
    }
    seenBugs.add(bug.bugId);

    // exception record validation — zero categories without reason/approver
    if (bug.exception !== undefined) {
      const { category, reason, approvedBy } = bug.exception;
      if (!(EXCEPTION_CATEGORIES as readonly string[]).includes(category)) {
        failures.push({ kind: "unknown-exception-category", bugId: bug.bugId, detail: `exception category "${String(category)}" is not one of the recorded three` });
        continue;
      }
      if (!reason || typeof reason !== "string") {
        failures.push({ kind: "exception-without-reason", bugId: bug.bugId, detail: `exception of category "${category}" needs a recorded reason` });
        continue;
      }
      if (!approvedBy || typeof approvedBy !== "string") {
        failures.push({ kind: "exception-without-approver", bugId: bug.bugId, detail: `exception of category "${category}" needs an approving independent reviewer (RV)` });
        continue;
      }
      excepted.push({ bugId: bug.bugId, category, approvedBy });
      continue;
    }

    // linkage: at least one test tagged with the bug id
    const testIds = tests
      .filter((test) => test.tags.includes(bug.bugId))
      .map((test) => test.testId);
    if (testIds.length === 0) {
      failures.push({
        kind: "missing-test",
        bugId: bug.bugId,
        detail: `closed bug "${bug.bugId}" has no regression test tagged with its id (convention: regression/${bug.bugId}-<slug>) and no recorded exception`,
      });
    } else {
      linked.push({ bugId: bug.bugId, testIds });
    }
  }

  const ok = failures.length === 0;
  return {
    ok,
    linked,
    excepted,
    failures,
    logLine: `[regression][link] closed=${closedBugs.length} linked=${linked.length} excepted=${excepted.length} failures=${failures.length} verdict=${ok ? "PASS" : "FAIL"}`,
  };
}
