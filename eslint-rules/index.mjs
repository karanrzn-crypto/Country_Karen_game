/**
 * eslint-rules/index.mjs — the local farmandeh ESLint plugin bundle
 * (WBS-002034). Loaded by eslint.config.js; the rules are the sim-core
 * determinism extensions beyond no-restricted-* expressiveness:
 *
 *   no-unordered-collection-iteration  Map/Set iteration ban (LINT-DET-ORDER)
 *   no-unordered-float-reduction       .reduce +/* ban (LINT-DET-ORDER)
 *
 * Fixtures live in packages/sim-core/fixtures/lint (violations) and
 * packages/sim-core/fixtures/lint/approved (20 approved patterns) and
 * are asserted by scripts/test-lint-rules.mjs.
 */
import noUnorderedCollectionIteration from "./no-unordered-collection-iteration.mjs";
import noUnorderedFloatReduction from "./no-unordered-float-reduction.mjs";

export const farmandehRules = {
  rules: {
    "no-unordered-collection-iteration": noUnorderedCollectionIteration,
    "no-unordered-float-reduction": noUnorderedFloatReduction,
  },
};

export default farmandehRules;
