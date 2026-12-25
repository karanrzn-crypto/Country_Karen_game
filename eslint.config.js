/**
 * eslint.config.js — shared ESLint flat config (WBS-001044).
 *
 * Scope rules (per docs/CODING_STANDARDS.md):
 *  - LINT-DET-DATE (CS-05): no wall-clock APIs inside the simulation core
 *    (sim-core, contracts, data-scenario): Date, performance, setTimeout,
 *    setInterval are denied globals there.
 *  - LINT-DET-RAND (CS-06): Math.random denied as a property in the same
 *    scope; entropy only flows through the seeded KRN PRNG streams.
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
 */
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import babelParser from "@babel/eslint-parser";
import globals from "globals";

export default defineConfig([
  globalIgnores([
    "**/node_modules/**",
    "packages/**/spikes/**",    // P02 throwaway spike code (WBS-038030 boundary note)
    "packages/**/fixtures/**",  // lint/boundary fixtures — test inputs, not product code
    "spikes/**",                // P02 headless spikes (root)
    "packages/ui/spikes/shell/dist/**",
  ]),
  js.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: {
      sourceType: "module",
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          // built-in babel parser grammar plugins (no runtime transform)
          parserOpts: { plugins: ["typescript"] },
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
    // Node execution contexts: repo scripts and the perf harness run under
    // Node (console/process/Buffers are legitimate there; the simulation
    // core keeps its own stricter scope two blocks below).
    files: ["scripts/**/*.mjs", "scripts/**/*.cjs", "tools/**/*.mjs", "packages/tools/perf/**/*.ts", ".dependency-cruiser.cjs", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ["packages/sim-core/**/*.ts", "packages/contracts/**/*.ts", "packages/data-scenario/**/*.ts"],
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
    },
  },
]);
