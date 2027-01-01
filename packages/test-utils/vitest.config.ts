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
  // P05 wave 13 (WBS-008058): the desktop-edge map tests join the suite —
  // the binding/data/view/keyboard modules live under apps/desktop/src/map.
  include: ["packages/**/tests/**/*.test.ts", "apps/desktop/tests/**/*.test.ts"],
  coverage: {
    provider: "v8",
    reporter: ["json-summary", "text"],
    reportsDirectory: "coverage",
    // measure SOURCE files of workspace packages, not the tests themselves;
    // P05 wave 19: .tsx sources (the React shell) join the measurement
    include: ["packages/**/src/**/*.ts", "packages/**/src/**/*.tsx", "apps/desktop/src/**/*.ts"],
  },
});
