/**
 * packages/tools/flaky/src/index.ts — flaky-test detection with rerun and
 * quarantine marking (WBS-006032; policy from TST#flaky-tests, decision
 * AUTO-059).
 *
 * Two distinct jobs, matching the two policy tiers:
 *   1. RERUN CLASSIFICATION (the CI quick check, this task's acceptance):
 *      rerun a FAILING test a bounded number of times (default 5) and mark
 *      it flaky when pass and fail BOTH occur. A test that fails every time
 *      is a red test, not a flaky one — it keeps failing the build.
 *   2. POLICY RATE (the nightly tier, proposed ASM-TST-04): a test is
 *      "flaky by policy" when its failure rate over the last 50 runs
 *      exceeds 2%. `flakyRate` and `isFlakyByPolicy` implement that check
 *      for the nightly CI tier that owns the 50-run counts.
 *
 * QUARANTINE (TST#flaky-tests rules, all enforced here):
 *   - every quarantine entry carries an owner, a linked bug id and an
 *     expiry date — quarantine without a filed bug is NOT accepted
 *     (quarantine must not hide a real bug);
 *   - maximum quarantine duration is 5 working days (proposed) — entries
 *     with a longer horizon are rejected; after expiry the only futures are
 *     fix (→ active) or retire (→ retired) with a recorded reason;
 *   - tests of a DETERMINISTIC scenario class (C-REPLAY, C-GOLDEN,
 *     C-PROPERTY, C-CHAIN, C-RECON, C-SAVE) are NEVER quarantined:
 *     instability there is a determinism violation (AUTO-050), filed as an
 *     S1/S2 bug instead.
 *
 * Dev-only leaf package (ADR-0002 amendment): no workspace dependencies,
 * nothing from here ships in the sim build.
 */
import { createHash } from "node:crypto";

/** Outcome of one test run. */
export type RunOutcome = "pass" | "fail";

/** The 10 scenario classes of TST#scenario-classes; the 6 deterministic ones may never be quarantined. */
export const DETERMINISTIC_CLASSES = [
  "C-REPLAY",
  "C-GOLDEN",
  "C-PROPERTY",
  "C-CHAIN",
  "C-RECON",
  "C-SAVE",
] as const;

export type DeterministicClass = (typeof DETERMINISTIC_CLASSES)[number];

/** All 10 scenario classes (deterministic + statistical) — for validation. */
export const SCENARIO_CLASSES = [
  ...DETERMINISTIC_CLASSES,
  "C-AI",
  "C-LR",
  "C-E2E",
  "C-PERF",
] as const;

export type ScenarioClass = (typeof SCENARIO_CLASSES)[number];

/** Nightly policy constants (proposed ASM-TST-04). */
export const FLAKY_POLICY_WINDOW = 50;
export const FLAKY_POLICY_THRESHOLD = 0.02;

/** Classification of one test after a bounded rerun series. */
export type RerunClassification = "pass" | "fail" | "flaky";

export interface RerunReport {
  /** The test these runs belong to (for logs and reports). */
  testId: string;
  /** Ordered outcomes, one per rerun. */
  outcomes: RunOutcome[];
  /** How many reruns were requested vs executed. */
  reruns: number;
  /** pass = all green, fail = all red, flaky = mixed. */
  classification: RerunClassification;
  /** Failure rate over the observed runs (0..1). */
  failureRate: number;
  /** One structured log line (LG evidence trail). */
  logLine: string;
}

/**
 * Rerun a failing test up to `reruns` times (default 5) and classify it.
 * The test function reports its own outcome per run (synthetic in tests;
 * in CI the runner adapter translates vitest exit codes). Pure — the
 * caller supplies the outcomes through the callback; no randomness here.
 */
export function rerunAndClassify(
  testId: string,
  runOnce: (attempt: number) => RunOutcome,
  reruns = 5,
): RerunReport {
  if (!Number.isInteger(reruns) || reruns < 1) {
    throw new RangeError(`reruns must be a positive integer, got ${String(reruns)}`);
  }
  const outcomes: RunOutcome[] = [];
  for (let attempt = 1; attempt <= reruns; attempt++) {
    outcomes.push(runOnce(attempt));
  }
  const failures = outcomes.filter((o) => o === "fail").length;
  const failureRate = failures / outcomes.length;
  let classification: RerunClassification;
  if (failures === 0) classification = "pass";
  else if (failures === outcomes.length) classification = "fail";
  else classification = "flaky";
  return {
    testId,
    outcomes,
    reruns,
    classification,
    failureRate,
    logLine: `[flaky][rerun] test=${testId} reruns=${reruns} failures=${failures} verdict=${classification}`,
  };
}

/** Failure rate over a window of recorded outcomes (nightly tier input). */
export function flakyRate(outcomes: readonly RunOutcome[]): number {
  if (outcomes.length === 0) return 0;
  return outcomes.filter((o) => o === "fail").length / outcomes.length;
}

/**
 * Policy verdict (proposed ASM-TST-04): flaky when the failure rate over
 * the last `window` runs (default 50) exceeds `threshold` (default 2%).
 * Windows shorter than the policy window are rejected — a rate over 3 runs
 * is not the policy's evidence.
 */
export function isFlakyByPolicy(
  outcomes: readonly RunOutcome[],
  options: { window?: number; threshold?: number } = {},
): boolean {
  const window = options.window ?? FLAKY_POLICY_WINDOW;
  const threshold = options.threshold ?? FLAKY_POLICY_THRESHOLD;
  if (!Number.isInteger(window) || window < 1) {
    throw new RangeError(`window must be a positive integer, got ${String(window)}`);
  }
  if (outcomes.length < window) {
    throw new RangeError(`policy verdict needs at least ${window} runs, got ${outcomes.length}`);
  }
  return flakyRate(outcomes.slice(-window)) > threshold;
}

// ---------------------------------------------------------------------------
// Quarantine list
// ---------------------------------------------------------------------------

/** One quarantine entry — owner, linked bug id and expiry are all mandatory. */
export interface QuarantineEntry {
  /** Catalogue test id (TC-<NNNN>). */
  testId: string;
  /** Scenario class of the test (deterministic classes are rejected). */
  scenarioClass: ScenarioClass;
  /** Exactly one owner (catalogue owner field). */
  owner: string;
  /** Linked bug id — quarantine without a filed bug is not allowed. */
  bugId: string;
  /** Expiry date, ISO `YYYY-MM-DD`. Mandatory; horizon checked against maxDays. */
  expiresAt: string;
  /** Recorded reason (what makes the test unstable). */
  reason: string;
}

/** Stored quarantine record (entry + bookkeeping). */
export interface QuarantineRecord extends QuarantineEntry {
  /** SHA-256 of the entry's canonical fields — binds list changes to reviews. */
  entryHash: string;
}

export type QuarantineRejection =
  | "missing-owner"
  | "missing-bug"
  | "missing-expiry"
  | "bad-expiry-format"
  | "horizon-too-long"
  | "deterministic-class"
  | "unknown-class"
  | "duplicate";

export class QuarantineError extends Error {
  readonly reason: QuarantineRejection;
  constructor(reason: QuarantineRejection, detail: string) {
    super(`QuarantineError [${reason}]: ${detail}`);
    this.name = "QuarantineError";
    this.reason = reason;
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Maximum quarantine horizon (proposed ASM-TST-04): 5 days. */
export const MAX_QUARANTINE_DAYS = 5;

function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) {
    throw new QuarantineError("bad-expiry-format", `unparseable date(s): ${fromIso} → ${toIso}`);
  }
  return (to - from) / 86_400_000;
}

function entryHashOf(entry: QuarantineEntry): string {
  const canonical = JSON.stringify({
    bugId: entry.bugId,
    expiresAt: entry.expiresAt,
    owner: entry.owner,
    reason: entry.reason,
    scenarioClass: entry.scenarioClass,
    testId: entry.testId,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export interface QuarantineList {
  /** Add an entry; throws QuarantineError with a named reason on any violation. */
  quarantine(entry: QuarantineEntry, today: string): QuarantineRecord;
  /** All active (non-expired as of `today`) records. */
  active(today: string): QuarantineRecord[];
  /** Records whose expiry is on or before `today` — fix or retire. */
  expired(today: string): QuarantineRecord[];
  /** Whether the test id is quarantined and active as of `today`. */
  isQuarantined(testId: string, today: string): boolean;
  get size(): number;
}

export function createQuarantineList(): QuarantineList {
  const byTest = new Map<string, QuarantineRecord>();
  const order: QuarantineRecord[] = [];

  return {
    quarantine(entry: QuarantineEntry, today: string): QuarantineRecord {
      if (!entry.testId || typeof entry.testId !== "string") {
        throw new QuarantineError("duplicate", "testId is required");
      }
      if (!entry.owner || typeof entry.owner !== "string") {
        throw new QuarantineError("missing-owner", `test "${entry.testId}": quarantine needs exactly one owner (0 without)`);
      }
      if (!entry.bugId || typeof entry.bugId !== "string") {
        throw new QuarantineError("missing-bug", `test "${entry.testId}": quarantine without a filed bug is not allowed`);
      }
      if (!entry.reason || typeof entry.reason !== "string") {
        throw new QuarantineError("missing-bug", `test "${entry.testId}": a recorded reason is required`);
      }
      if (typeof entry.expiresAt !== "string" || !ISO_DATE.test(entry.expiresAt)) {
        throw new QuarantineError("bad-expiry-format", `test "${entry.testId}": expiresAt must be an ISO YYYY-MM-DD date, got ${String(entry.expiresAt)}`);
      }
      if (!ISO_DATE.test(today)) {
        throw new QuarantineError("bad-expiry-format", `today must be an ISO YYYY-MM-DD date, got ${String(today)}`);
      }
      if (!SCENARIO_CLASSES.includes(entry.scenarioClass)) {
        throw new QuarantineError("unknown-class", `test "${entry.testId}": unknown scenario class "${String(entry.scenarioClass)}"`);
      }
      if ((DETERMINISTIC_CLASSES as readonly string[]).includes(entry.scenarioClass)) {
        throw new QuarantineError(
          "deterministic-class",
          `test "${entry.testId}" is class ${entry.scenarioClass}: instability there is a determinism violation (AUTO-050), filed as an S1/S2 bug — NEVER quarantined`,
        );
      }
      const horizon = daysBetween(today, entry.expiresAt);
      if (horizon < 0) {
        throw new QuarantineError("bad-expiry-format", `test "${entry.testId}": expiry ${entry.expiresAt} is in the past (today=${today})`);
      }
      if (horizon > MAX_QUARANTINE_DAYS) {
        throw new QuarantineError("horizon-too-long", `test "${entry.testId}": quarantine horizon ${horizon} days exceeds the maximum of ${MAX_QUARANTINE_DAYS} working days`);
      }
      if (byTest.has(entry.testId)) {
        throw new QuarantineError("duplicate", `test "${entry.testId}" is already quarantined`);
      }
      const record: QuarantineRecord = { ...entry, entryHash: entryHashOf(entry) };
      byTest.set(entry.testId, record);
      order.push(record);
      return { ...record };
    },
    active(today: string): QuarantineRecord[] {
      return order.filter((r) => r.expiresAt > today).map((r) => ({ ...r }));
    },
    expired(today: string): QuarantineRecord[] {
      return order.filter((r) => r.expiresAt <= today).map((r) => ({ ...r }));
    },
    isQuarantined(testId: string, today: string): boolean {
      const record = byTest.get(testId);
      return record !== undefined && record.expiresAt > today;
    },
    get size(): number {
      return order.length;
    },
  };
}
