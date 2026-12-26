/**
 * packages/test-utils/vitest.config.ts — the repo-wide Vitest instance
 * (WBS-006022 base + WBS-006030/006031 stage wiring).
 *
 * Run from the repo ROOT (scripts/run-fast-tests.mjs and
 * scripts/run-coverage.mjs do this) with:
 *   vitest run --config packages/test-utils/vitest.config.ts [--coverage.enabled]
 */
import { defineBaseTestConfig } from "./vitest.base.ts";

export default defineBaseTestConfig({
  include: ["packages/**/tests/**/*.test.ts"],
  coverage: {
    provider: "v8",
    reporter: ["json-summary", "text"],
    reportsDirectory: "coverage",
    // measure SOURCE files of workspace packages, not the tests themselves
    include: ["packages/**/src/**/*.ts"],
  },
});
