/**
 * packages/test-utils/vitest.base.ts — shared Vitest + fast-check base
 * settings (WBS-006022).
 *
 * The single base every test run in the repo builds on:
 *   - timeout default 30 s (WBS-006022 acceptance);
 *   - ONE seed line per test file, logged by the seed reporter (the seed is
 *     fixed in CI = DEFAULT_TEST_SEED unless FARMANDEH_TEST_SEED overrides it
 *     for a local rerun — the override is always visible in the log line);
 *   - the default reporter stays on (CI reads it; humans read it).
 *
 * CI wiring belongs to build/ci/test-fast.yml + scripts/run-fast-tests.mjs
 * (WBS-006030), not to this file.
 */
import { defineConfig } from "vitest/config";
import type { Reporter } from "vitest/node";
import { DEFAULT_TEST_SEED } from "./src/seed.ts";

export interface BaseTestConfigInput {
  /** Test file globs, relative to the repo root (the runner's cwd). */
  include?: string[];
  /** Extra reporters appended after "default" and the seed reporter. */
  extraReporters?: Reporter[];
  /** Coverage defaults (enabled only when the coverage stage passes --coverage.enabled). */
  coverage?: Record<string, unknown>;
  /** Any additional test options, last word wins. */
  testOverrides?: Record<string, unknown>;
}

/** Resolve the run seed: env override wins (local reruns), else the frozen default. */
export function resolveTestSeed(env: Record<string, string | undefined> = process.env): number {
  const raw = env["FARMANDEH_TEST_SEED"];
  if (raw === undefined || raw === "") return DEFAULT_TEST_SEED;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new RangeError(`FARMANDEH_TEST_SEED must be a non-negative integer, got "${raw}"`);
  }
  return parsed >>> 0;
}

/**
 * Custom reporter that logs exactly ONE seed line per finished test file —
 * the "seed appears in test output" requirement of WBS-006021/006022 and the
 * C-PROPERTY class rule (seeds are recorded before the run, never re-rolled).
 */
export function createSeedLineReporter(seed: number): Reporter {
  return {
    onTestModuleEnd(testModule: { moduleId: string }): void {
      console.log(`[test-utils][seed] file=${testModule.moduleId} seed=${seed}`);
    },
  } satisfies Reporter;
}

/** Build the base Vitest config. */
export function defineBaseTestConfig(input: BaseTestConfigInput = {}) {
  const seed = resolveTestSeed();
  return defineConfig({
    test: {
      include: input.include ?? ["packages/**/tests/**/*.test.ts"],
      // vitest 5 spelling of the 30 s default test timeout (WBS-006022);
      // under the coverage stage (FARMANDEH_COVERAGE=1 set by
      // scripts/run-coverage.mjs) the v8 instrumentation slows every suite
      // 2-4x, so the default scales ×5 — the PERF-SMOKE-v2 sensitivity
      // pattern (a timing claim under instrumentation is not evidence)
      testTimeout: process.env.FARMANDEH_COVERAGE ? 150_000 : 30_000,
      reporters: ["default", createSeedLineReporter(seed), ...(input.extraReporters ?? [])],
      // deterministic module order per run (no shuffle in CI; sequence.seed
      // still exists so a shuffled LOCAL run is reproducible)
      sequence: { shuffle: false, seed },
      // coverage options live UNDER test.coverage in vitest 5 (WBS-006031);
      // a top-level `coverage` key is silently ignored
      ...(input.coverage ? { coverage: input.coverage } : {}),
      ...(input.testOverrides ?? {}),
    },
  });
}
