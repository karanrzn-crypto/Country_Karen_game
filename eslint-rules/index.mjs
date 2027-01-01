/**
 * eslint-rules/index.mjs — the local farmandeh ESLint plugin bundle
 * (WBS-002034). Loaded by eslint.config.js; the rules are the sim-core
 * determinism extensions beyond no-restricted-* expressiveness:
 *
 *   no-unordered-collection-iteration  Map/Set iteration ban (LINT-DET-ORDER)
 *   no-unordered-float-reduction       .reduce +/* ban (LINT-DET-ORDER)
 *   no-world-read-in-ai                world-state import ban in ai/ (LINT-AIC-WORLD-READ, WBS-034040)
 *   no-raw-number-rendering            raw number JSX render ban in ui/ (LINT-UIX-RAW-NUMBER, WBS-038061)
 *
 * Fixtures live in packages/sim-core/fixtures/lint (violations) and
 * packages/sim-core/fixtures/lint/approved (20 approved patterns) and
 * are asserted by scripts/test-lint-rules.mjs; the UIX raw-number
 * fixtures live in packages/ui/fixtures/lint.
 */
import noUnorderedCollectionIteration from "./no-unordered-collection-iteration.mjs";
import noUnorderedFloatReduction from "./no-unordered-float-reduction.mjs";
import noWorldReadInAi from "./no-world-read-in-ai.mjs";
import noRawNumberRendering from "./no-raw-number-rendering.mjs";

export const farmandehRules = {
  rules: {
    "no-unordered-collection-iteration": noUnorderedCollectionIteration,
    "no-unordered-float-reduction": noUnorderedFloatReduction,
    "no-world-read-in-ai": noWorldReadInAi,
    "no-raw-number-rendering": noRawNumberRendering,
  },
};

export default farmandehRules;
