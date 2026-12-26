/**
 * packages/test-utils/src/index.ts — the FROZEN test-utils API surface
 * (WBS-006039).
 *
 * Every helper from TST.021 to TST.038 that domains are allowed to build on
 * is re-exported here, and FROZEN_TEST_API lists the surface explicitly: the
 * export-snapshot test (tests/api-surface.test.ts) fails when the public
 * surface and this reference list drift apart in EITHER direction. Domain
 * tests depend on this contract; changes need a CHG record.
 *
 * Frozen contents (owner: TST):
 *   - seeded helper           (TST.021)  seed.ts
 *   - Vitest base config      (TST.022)  vitest.base.ts
 *   - fixture loader          (TST.023)  fixtures/loader.ts
 *   - mini-scenario registry  (TST.024)  fixtures/registry.ts
 *   - state-hash helper       (TST.025)  snapshot/hash.ts
 *   - golden workflow         (TST.026)  snapshot/golden.ts
 *   - property wrapper        (TST.027)  property/wrap.ts
 *   - invariant registry      (TST.028)  invariants/registry.ts
 *   - mutation injector       (TST.029)  mutation/inject.ts
 *   - perf hooks              (TST.038)  perf/hooks.ts
 */

// ---- seeded helper (WBS-006021) -----------------------------------------
export {
  DEFAULT_TEST_SEED,
  createSeededPrng,
  deriveSeed,
  fnv1a32,
  logSeed,
} from "./seed.ts";
export type { SeededReader } from "./seed.ts";

// ---- shared Vitest base config (WBS-006022) ------------------------------
export {
  createSeedLineReporter,
  defineBaseTestConfig,
  resolveTestSeed,
} from "../vitest.base.ts";
export type { BaseTestConfigInput } from "../vitest.base.ts";

// ---- fixture loader (WBS-006023) ----------------------------------------
export {
  FixtureValidationError,
  loadFixture,
} from "./fixtures/loader.ts";
export type {
  FixtureErrorCode,
  FixtureFieldSchema,
  FixtureFieldType,
  FixtureSchema,
  LoadedFixture,
} from "./fixtures/loader.ts";

// ---- mini-scenario registry (WBS-006024) --------------------------------
export {
  createFixtureRegistry,
  RegistryError,
} from "./fixtures/registry.ts";
export type { FixtureRecord, FixtureRegistry } from "./fixtures/registry.ts";

// ---- canonical state hash (WBS-006025) ----------------------------------
export {
  canonicalize,
  CanonicalisationError,
  compareStates,
  stableStringify,
  stateHash,
} from "./snapshot/hash.ts";
export type { StateComparison } from "./snapshot/hash.ts";

// ---- golden update workflow (WBS-006026) --------------------------------
export {
  createGoldenWorkflow,
  NoGoldenError,
  UnapprovedGoldenUpdateError,
} from "./snapshot/golden.ts";
export type {
  GoldenApproval,
  GoldenApprovalRecord,
  GoldenFileIo,
  GoldenWorkflow,
} from "./snapshot/golden.ts";

// ---- property wrapper (WBS-006027) ---------------------------------------
export {
  DEFAULT_PROPERTY_CASES,
  MAX_PROPERTY_CASES,
  MIN_PROPERTY_CASES,
  PropertyConfigError,
  runProperty,
} from "./property/wrap.ts";
export type { PropertyOptions, PropertyRunResult } from "./property/wrap.ts";

// ---- named invariant registry (WBS-006028) -------------------------------
export {
  createInvariantRegistry,
  INVARIANT_FAMILIES,
  InvariantRegistryError,
} from "./invariants/registry.ts";
export type {
  InvariantCadence,
  InvariantCheckResult,
  InvariantFamilyId,
  InvariantRecord,
  InvariantRegistry,
} from "./invariants/registry.ts";

// ---- mutation sanity injector (WBS-006029) -------------------------------
export {
  injectMutation,
  mutationIds,
  MUTATION_VARIANTS,
  referencePipeline,
  UnknownMutationError,
} from "./mutation/inject.ts";
export type { ApplyAll, MutationVariant } from "./mutation/inject.ts";

// ---- performance hooks (WBS-006038) --------------------------------------
export {
  createPerfHooks,
  DEFAULT_MEMORY_SAMPLE_EVERY,
  PERF_HOOK_CATALOG,
  PerfConfigError,
} from "./perf/hooks.ts";
export type {
  PerfHookId,
  PerfHooks,
  PerfHooksOptions,
  PerfSample,
  PerfUnit,
  SampleSink,
} from "./perf/hooks.ts";

/**
 * The reference list of the frozen surface — one entry per exported name
 * (values and types). The export-snapshot test compares this list against
 * the module's actual exports and fails on any drift (0 unexported helpers
 * used by domain tests, 0 silent additions).
 */
export const FROZEN_TEST_API: readonly string[] = [
  // vitest.base.ts (TST.022)
  "BaseTestConfigInput",
  "createSeedLineReporter",
  "defineBaseTestConfig",
  "resolveTestSeed",
  // seed.ts
  "DEFAULT_TEST_SEED",
  "SeededReader",
  "createSeededPrng",
  "deriveSeed",
  "fnv1a32",
  "logSeed",
  // fixtures/loader.ts
  "FixtureErrorCode",
  "FixtureValidationError",
  "FixtureFieldSchema",
  "FixtureFieldType",
  "FixtureSchema",
  "LoadedFixture",
  "loadFixture",
  // fixtures/registry.ts
  "FixtureRecord",
  "FixtureRegistry",
  "RegistryError",
  "createFixtureRegistry",
  // snapshot/hash.ts
  "CanonicalisationError",
  "StateComparison",
  "canonicalize",
  "compareStates",
  "stableStringify",
  "stateHash",
  // snapshot/golden.ts
  "GoldenApproval",
  "GoldenApprovalRecord",
  "GoldenFileIo",
  "GoldenWorkflow",
  "NoGoldenError",
  "UnapprovedGoldenUpdateError",
  "createGoldenWorkflow",
  // property/wrap.ts
  "DEFAULT_PROPERTY_CASES",
  "MAX_PROPERTY_CASES",
  "MIN_PROPERTY_CASES",
  "PropertyConfigError",
  "PropertyOptions",
  "PropertyRunResult",
  "runProperty",
  // invariants/registry.ts
  "INVARIANT_FAMILIES",
  "InvariantCadence",
  "InvariantCheckResult",
  "InvariantFamilyId",
  "InvariantRecord",
  "InvariantRegistry",
  "InvariantRegistryError",
  "createInvariantRegistry",
  // mutation/inject.ts
  "ApplyAll",
  "MutationVariant",
  "MUTATION_VARIANTS",
  "UnknownMutationError",
  "injectMutation",
  "mutationIds",
  "referencePipeline",
  // perf/hooks.ts
  "DEFAULT_MEMORY_SAMPLE_EVERY",
  "PERF_HOOK_CATALOG",
  "PerfConfigError",
  "PerfHookId",
  "PerfHooks",
  "PerfHooksOptions",
  "PerfSample",
  "PerfUnit",
  "SampleSink",
  "createPerfHooks",
  // index.ts (this contract itself)
  "FROZEN_TEST_API",
];
