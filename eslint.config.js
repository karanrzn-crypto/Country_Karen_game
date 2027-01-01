/**
 * eslint.config.js — shared ESLint flat config (WBS-001044).
 *
 * Scope rules (per docs/CODING_STANDARDS.md):
 *  - LINT-DET-DATE (CS-05): no wall-clock APIs inside the simulation core
 *    (sim-core, contracts, data-scenario): Date, performance, setTimeout,
 *    setInterval are denied globals there.
 *  - LINT-DET-RAND (CS-06): Math.random denied as a property in the same
 *    scope plus packages/test-utils (WBS-006021 acceptance: zero Math.random
 *    in the test-utils package — test randomness flows only through the
 *    seeded helper); entropy only flows through the seeded KRN PRNG streams.
 *  - LINT-CATCH (CS-09): no-empty catch blocks everywhere.
 *  - LINT-NAMING-CORE (CS-03, JS-visible subset): camelcase for identifiers.
 *    The TypeScript-aware part of naming enforcement (PascalCase types via
 *    @typescript-eslint/naming-convention) is DEFERRED with a tracked
 *    condition: typescript-eslint 8.77.0 peer-requires typescript <6.1.0 and
 *    this repo pins typescript 7.1.2 (ADR-0001), so installing it would
 *    break MONO-002 (pnpm --strict-peer-dependencies). Revisit when
 *    typescript-eslint ships TS-7 support. Recorded in WBS-001044 evidence.
 *
 * Determinism-rule fixtures live under packages/<pkg>/fixtures and are
 * excluded from the product lint run (they are test inputs for
 * scripts/test-lint-rules.mjs, which lints them with ignore:false).
 * The local farmandeh plugin (eslint-rules/) carries the WBS-002034
 * order rules — Map/Set iteration and floating-reduction bans.
 */
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import babelParser from "@babel/eslint-parser";
import globals from "globals";
import farmandehRules from "./eslint-rules/index.mjs";

export default defineConfig([
  globalIgnores([
    "**/node_modules/**",
    "packages/**/spikes/**",    // P02 throwaway spike code (WBS-038030 boundary note)
    "packages/**/fixtures/**",  // lint/boundary fixtures — test inputs, not product code
    "spikes/**",                // P02 headless spikes (root)
    "packages/ui/spikes/shell/dist/**",
    // WBS-008058: the esbuild-bundled session page (generated from
    // apps/desktop/scripts/session-entry.ts — the source is linted, the
    // bundle is a build product with the inlined engine)
    "apps/desktop/scripts/session-bundle.mjs",
    // WBS-008060: same pattern for the zoom-identity sweep page bundle
    // (generated from apps/desktop/scripts/zoom-identity-entry.ts)
    "apps/desktop/scripts/zoom-identity-bundle.mjs",
    // P05 wave 19 (WBS-038039): the esbuild-bundled shell session page
    // (generated from apps/desktop/scripts/shell-session-entry.tsx)
    "apps/desktop/scripts/shell-session-bundle.mjs",
  ]),
  js.configs.recommended,
  {
    // P05 wave 19: .tsx sources (the React shell) parse with the SAME
    // babel parser + the jsx grammar plugin alongside typescript.
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      sourceType: "module",
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          // built-in babel parser grammar plugins (no runtime transform)
          parserOpts: { plugins: ["typescript", "jsx"] },
        },
      },
    },
    rules: {
      // no-undef is unreliable on TS type syntax with a non-TS-aware scope
      // analysis (type references read as undefined variables). The strict
      // `tsc --noEmit` type-check stage of `pnpm verify` owns undefined-
      // identifier detection for TS instead (this is the typescript-eslint
      // project's own recommendation when using a non-TS parser).
      "no-undef": "off",
      // PascalCase identifiers in TS files are usually type references the
      // babel scope analysis cannot see as used; genuinely unused locals are
      // caught precisely by tsc noUnusedLocals (tsconfig.base.json).
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^[A-Z]" }],
    },
  },
  {
    rules: {
      "no-empty": "error",          // LINT-CATCH (CS-09): no swallowed errors
      // LINT-NAMING-CORE (CS-03): camelCase identifiers; property/JSON-key
      // names exempt (artifact schemas use snake_case, e.g. perf-smoke fields)
      camelcase: ["error", { properties: "never" }],
    },
  },
  {
    // Node execution contexts: repo scripts, the perf harness, the P03/TST
    // dev-only tool packages (flaky/evidence/regression/catalog — they spawn
    // processes, hash files and stamp ISO dates in manifests, which is legal
    // outside the simulation core) and test-utils (perf hooks measure wall
    // time and memory on purpose; LINT-DET-DATE stays scoped to the sim
    // core) run under Node.
    files: ["scripts/**/*.mjs", "scripts/**/*.cjs", "tools/**/*.mjs", "packages/tools/perf/**/*.ts", "packages/test-utils/**/*.ts", "packages/tools/flaky/**/*.ts", "packages/tools/evidence/**/*.ts", "packages/tools/regression/**/*.ts", "packages/tools/catalog/**/*.ts", "apps/desktop/scripts/**/*.mjs", ".dependency-cruiser.cjs", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // LINT-DET-DATE + LINT-DET-RAND + LINT-DET-ORDER: simulation core
    // (WBS-001044; order rules added by WBS-002034). P05 wave 1 extended the
    // scope to packages/sim-data/** — the geo data package (measurement,
    // derived attributes, dataset validation) must be exactly as
    // deterministic as the core: no wall clock, no entropy, ordered
    // iteration (ADR-0004 spirit; the datasets are reproducible artifacts).
    files: ["packages/sim-core/**/*.ts", "packages/contracts/**/*.ts", "packages/data-scenario/**/*.ts", "packages/sim-data/**/*.ts"],
    plugins: { farmandeh: farmandehRules },
    rules: {
      "no-restricted-globals": ["error",
        { name: "Date", message: "LINT-DET-DATE (CS-05): wall-clock time is forbidden in the simulation core; consume the simulation clock (KRN/TIM, ADR-0004)." },
        { name: "performance", message: "LINT-DET-DATE (CS-05): performance.now() is wall-clock; use the simulation clock." },
        { name: "setTimeout", message: "LINT-DET-DATE (CS-05): no timers in the simulation core; scheduling belongs to TIM (AUTO-052)." },
        { name: "setInterval", message: "LINT-DET-DATE (CS-05): no timers in the simulation core; scheduling belongs to TIM (AUTO-052)." },
      ],
      "no-restricted-properties": ["error",
        { object: "Math", property: "random", message: "LINT-DET-RAND (CS-06): Math.random is forbidden; entropy flows only through the seeded KRN PRNG streams (ADR-0004)." },
      ],
      // LINT-DET-ORDER (WBS-002034, ADR-0004 DET-R2): unordered Map/Set
      // iteration and unordered floating reductions — the 2 constructs
      // beyond no-restricted-* expressiveness, each with negative fixtures
      // under packages/sim-core/fixtures/lint (asserted by
      // scripts/test-lint-rules.mjs with ignore:false).
      "farmandeh/no-unordered-collection-iteration": "error",
      "farmandeh/no-unordered-float-reduction": "error",
    },
  },
  {
    // LINT-AIC-WORLD-READ (WBS-034040, AIC#fairness): the ai package never
    // imports world-state modules. AI reads external facts ONLY through the
    // KNW view API (knowledge/index.ts), own-country truth through the KRN
    // owner-truth views, and changes the world ONLY through the Command Bus
    // (kernel/commands/bus.ts) — the banned shortcuts of the fairness
    // contract, statically tripped on the module specifier by the local
    // rule (named/default/namespace/side-effect imports and re-exports; the
    // registry module's pure id/index utilities stay importable by name).
    // Scoped to src/ai plus the seeded mutation fixtures (asserted by
    // packages/sim-core/tests/ai/no-world-read.test.ts with ignore:false;
    // fixtures are globally ignored for the product lint run — test inputs).
    files: ["packages/sim-core/src/ai/**/*.ts", "packages/sim-core/fixtures/lint/ai-world-read-*.fixture.ts"],
    rules: {
      "farmandeh/no-world-read-in-ai": "error",
    },
  },
  {
    // LINT-UIX-RAW-NUMBER (WBS-038061 acceptance: "lint finds 0 raw number
    // renderings in components" — the Consistency rule UIX#Consistency:
    // every number a component renders flows through the formatter module).
    // Scoped to the React component sources of the UI package; fixtures
    // under packages/ui/fixtures/lint are asserted by
    // scripts/test-lint-rules.mjs (violation + approved patterns).
    files: ["packages/ui/src/**/*.tsx", "packages/ui/fixtures/lint/raw-number-*.fixture.tsx"],
    plugins: { farmandeh: farmandehRules },
    rules: {
      "farmandeh/no-raw-number-rendering": "error",
    },
  },
  {
    // LINT-DET-RAND only, additionally over packages/test-utils (WBS-006021):
    // the test PRNG is seeded, never Math.random. LINT-DET-DATE deliberately
    // does NOT cover test-utils — its perf hooks legitimately measure wall
    // time and memory (WBS-006038); test randomness is what must stay seeded.
    files: ["packages/test-utils/**/*.ts"],
    rules: {
      "no-restricted-properties": ["error",
        { object: "Math", property: "random", message: "LINT-DET-RAND (CS-06): Math.random is forbidden in test-utils; use the seeded test helper (WBS-006021) so every test run is reproducible." },
      ],
    },
  },
]);
