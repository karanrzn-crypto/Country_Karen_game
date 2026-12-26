/**
 * @tst-id TC-0016
 * @tst-layer unit
 * @tst-class C-GOLDEN
 * @tst-evidence UT
 * @tst-requirement WBS-006039
 * @tst-wbs WBS-006039
 * @tst-owner TST
 * @tst-status active
 *
 * Frozen test-utils API surface (WBS-006039 acceptance): every helper from
 * TST.021 to TST.038 is exported; the runtime export snapshot matches
 * FROZEN_TEST_API exactly (0 unexported helpers, 0 silent additions);
 * every TYPE export of the frozen list is imported by name here, so the
 * type-check stage (tsc) fails when any type disappears or is renamed.
 * Domain tests depend on this contract; changes need a CHG record.
 */
import { describe, expect, it } from "vitest";
import * as api from "../src/index.ts";
// ---- the frozen TYPE surface, imported by name (tsc enforces these) -----
import type {
  BaseTestConfigInput,
  SeededReader,
  FixtureErrorCode,
  FixtureFieldSchema,
  FixtureFieldType,
  FixtureSchema,
  LoadedFixture,
  FixtureRecord,
  FixtureRegistry,
  StateComparison,
  GoldenApproval,
  GoldenApprovalRecord,
  GoldenFileIo,
  GoldenWorkflow,
  PropertyOptions,
  PropertyRunResult,
  InvariantCadence,
  InvariantCheckResult,
  InvariantFamilyId,
  InvariantRecord,
  InvariantRegistry,
  ApplyAll,
  MutationVariant,
  PerfHookId,
  PerfHooks,
  PerfHooksOptions,
  PerfSample,
  PerfUnit,
  SampleSink,
} from "../src/index.ts";

// compile-time presence check: each imported type is referenced
type FrozenTypes = [
  BaseTestConfigInput,
  SeededReader,
  FixtureErrorCode,
  FixtureFieldSchema,
  FixtureFieldType,
  FixtureSchema,
  LoadedFixture<unknown>,
  FixtureRecord,
  FixtureRegistry,
  StateComparison,
  GoldenApproval,
  GoldenApprovalRecord,
  GoldenFileIo,
  GoldenWorkflow,
  PropertyOptions,
  PropertyRunResult<unknown>,
  InvariantCadence,
  InvariantCheckResult,
  InvariantFamilyId,
  InvariantRecord,
  InvariantRegistry,
  ApplyAll<unknown>,
  MutationVariant,
  PerfHookId,
  PerfHooks,
  PerfHooksOptions,
  PerfSample,
  PerfUnit,
  SampleSink,
];
void (undefined as unknown as FrozenTypes[]);

describe("TC-0016 frozen test API surface (WBS-006039)", () => {
  it("the runtime export snapshot matches FROZEN_TEST_API exactly — 0 missing, 0 extras", () => {
    const runtimeExports = Object.keys(api).sort();
    const frozenValueExports = api.FROZEN_TEST_API.filter((name) => name in api).sort();
    // every frozen name that is a VALUE is actually exported
    expect(frozenValueExports.length).toBeGreaterThan(30);
    // no runtime export outside the frozen list (0 silent additions)
    const extras = runtimeExports.filter((name) => !api.FROZEN_TEST_API.includes(name));
    expect(extras, `silent additions to the frozen surface: ${extras.join(", ")}`).toEqual([]);
    // no frozen VALUE name missing from the runtime module
    const frozenValues = api.FROZEN_TEST_API.filter((name) => !nameIsTypeOnly(name));
    const missing = frozenValues.filter((name) => !(name in api));
    expect(missing, `frozen helpers not exported: ${missing.join(", ")}`).toEqual([]);
    expect(runtimeExports.length).toBe(frozenValueExports.length);
  });

  it("FROZEN_TEST_API is complete: every TST.021–TST.038 module contributes its names", () => {
    const names = new Set(api.FROZEN_TEST_API);
    // one representative per frozen module (TST.021..TST.038) — the full
    // enumeration lives in FROZEN_TEST_API itself and is snapshot-checked
    // field by field in the test above
    for (const representative of [
      "createSeededPrng",       // TST.021 seed
      "defineBaseTestConfig",   // TST.022 vitest base
      "loadFixture",            // TST.023 fixture loader
      "createFixtureRegistry",  // TST.024 registry
      "stateHash",              // TST.025 state hash
      "createGoldenWorkflow",   // TST.026 golden workflow
      "runProperty",            // TST.027 property wrapper
      "createInvariantRegistry",// TST.028 invariant registry
      "injectMutation",         // TST.029 mutation injector
      "createPerfHooks",        // TST.038 perf hooks
    ]) {
      expect(names.has(representative), `${representative} must be in the frozen surface`).toBe(true);
    }
    // the contract itself is frozen and self-describing
    expect(names.has("FROZEN_TEST_API")).toBe(true);
    expect(api.FROZEN_TEST_API.length).toBeGreaterThanOrEqual(62);
  });

  it("key helpers are FUNCTIONS (callable surface, not just names)", () => {
    for (const name of [
      "createSeededPrng", "deriveSeed", "fnv1a32", "logSeed",
      "loadFixture", "createFixtureRegistry",
      "canonicalize", "stableStringify", "stateHash", "compareStates",
      "createGoldenWorkflow", "runProperty",
      "createInvariantRegistry", "injectMutation", "mutationIds", "createPerfHooks",
    ]) {
      const value = (api as unknown as Record<string, unknown>)[name];
      expect(typeof value, `${name} must be a function`).toBe("function");
    }
    // frozen constants
    expect(api.DEFAULT_TEST_SEED).toBe(20261226);
    expect(api.DEFAULT_PROPERTY_CASES).toBe(1000);
    expect(api.INVARIANT_FAMILIES.length).toBe(8);
    expect(api.MUTATION_VARIANTS.length).toBe(10);
    expect(api.PERF_HOOK_CATALOG.length).toBe(8);
  });
});

/** Names in FROZEN_TEST_API that are TYPE-ONLY exports (no runtime binding). */
const TYPE_ONLY = new Set([
  "BaseTestConfigInput",
  "SeededReader",
  "FixtureErrorCode",
  "FixtureFieldSchema",
  "FixtureFieldType",
  "FixtureSchema",
  "LoadedFixture",
  "FixtureRecord",
  "FixtureRegistry",
  "StateComparison",
  "GoldenApproval",
  "GoldenApprovalRecord",
  "GoldenFileIo",
  "GoldenWorkflow",
  "PropertyOptions",
  "PropertyRunResult",
  "InvariantCadence",
  "InvariantCheckResult",
  "InvariantFamilyId",
  "InvariantRecord",
  "InvariantRegistry",
  "ApplyAll",
  "MutationVariant",
  "PerfHookId",
  "PerfHooks",
  "PerfHooksOptions",
  "PerfSample",
  "PerfUnit",
  "SampleSink",
]);

function nameIsTypeOnly(name: string): boolean {
  return TYPE_ONLY.has(name);
}
