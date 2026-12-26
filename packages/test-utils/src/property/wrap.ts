/**
 * packages/test-utils/src/property/wrap.ts — property-test wrapper with seed
 * logging and shrink report (WBS-006027).
 *
 * Wraps fast-check so every property run (a) runs under an EXPLICIT seed that
 * is logged before the run, (b) reports the shrunk counterexample on failure
 * (not a raw stack trace), and (c) has a configurable, bounded case count.
 * Domain-specific properties are NOT included — they live in each domain's
 * test files (TST#test-layers rule 2) and call this wrapper.
 *
 * fast-check 5.x adaptation (ADR-0001 pins 5.0.1): v5 removed the synchronous
 * `fc.check` run-details API — `assert` is promise-based and reports through
 * plugins. The wrapper therefore runs `fc.assert` with a private capture
 * plugin (`noDefaultPlugins` + `noGlobalPlugins`, so nothing else reports or
 * throws) and builds the structured result from the captured RunDetails.
 * The run itself is asynchronous (returns a Promise); CONFIGURATION errors
 * (bad seed / case count) still throw synchronously, so
 * `expect(() => runProperty(...)).toThrow(PropertyConfigError)` keeps working.
 */
import * as fc from "fast-check";
import { DEFAULT_TEST_SEED } from "../seed.ts";

/** Case-count bounds — anything outside [10, 100000] is a caller bug. */
export const MIN_PROPERTY_CASES = 10;
export const MAX_PROPERTY_CASES = 100000;
export const DEFAULT_PROPERTY_CASES = 1000;

export class PropertyConfigError extends RangeError {
  constructor(message: string) {
    super(`PropertyConfigError: ${message}`);
    this.name = "PropertyConfigError";
  }
}

/** Structured outcome of one wrapped property run. */
export interface PropertyRunResult<Ts = unknown> {
  /** Property name (for logs and reports). */
  name: string;
  /** The seed that was used — always logged before the run (C-PROPERTY rule). */
  seed: number;
  /** Number of generated cases. */
  cases: number;
  /** Whether every case passed. */
  passed: boolean;
  /** The SHRUNK counterexample when failed (fast-check shrinking applied). */
  counterexample: Ts | undefined;
  /** Number of shrink steps fast-check needed to reach it. */
  numShrinks: number;
  /** Human-readable shrink report line (empty string when passed). */
  shrinkReport: string;
  /** Wall duration of the run in ms (measurement, not an assertion). */
  durationMs: number;
}

export interface PropertyOptions {
  /** Explicit seed; defaults to the frozen DEFAULT_TEST_SEED. */
  seed?: number;
  /** Case count in [10, 100000]; defaults to 1000. */
  cases?: number;
  /** Where the seed line is logged (spy-able in tests). */
  logLine?: (line: string) => void;
}

function normaliseOptions(name: string, options: PropertyOptions): { seed: number; cases: number; logLine: (line: string) => void } {
  const seed = options.seed ?? DEFAULT_TEST_SEED;
  if (!Number.isInteger(seed)) {
    throw new PropertyConfigError(`property "${name}": seed must be an integer, got ${String(seed)}`);
  }
  const cases = options.cases ?? DEFAULT_PROPERTY_CASES;
  if (!Number.isInteger(cases) || cases < MIN_PROPERTY_CASES || cases > MAX_PROPERTY_CASES) {
    throw new PropertyConfigError(`property "${name}": cases must be an integer within [${MIN_PROPERTY_CASES}, ${MAX_PROPERTY_CASES}], got ${String(cases)}`);
  }
  return { seed: seed >>> 0, cases, logLine: options.logLine ?? console.log };
}

/**
 * Run one property. The predicate throws/returns false to fail a case; the
 * wrapper converts the failure into a structured result with the shrunk
 * counterexample — it never rejects for a failing PROPERTY (only for a
 * misconfigured call, which throws synchronously).
 */
export function runProperty<Ts>(
  name: string,
  arbitrary: fc.Arbitrary<Ts>,
  predicate: (value: Ts) => boolean | void,
  options: PropertyOptions = {},
): Promise<PropertyRunResult<Ts>> {
  // synchronous validation — PropertyConfigError escapes before any promise
  const { seed, cases, logLine } = normaliseOptions(name, options);
  // seed logged BEFORE the run through the caller's sink (default console)
  logLine(`[test-utils][seed] property=${name} cases=${cases} seed=${seed}`);

  const property = fc.property(arbitrary, predicate);
  // fast-check 5.x types the property over the value TUPLE: Property<[Ts]>
  let details: fc.RunDetails<[Ts]> | undefined;
  const captureDetails: fc.Plugin<[Ts]> = () => ({
    onAllRunsComplete: (runDetails: fc.RunDetails<[Ts]>) => {
      details = runDetails;
    },
  });
  const startedAt = performance.now();
  const run = fc.assert(property, {
    seed,
    numRuns: cases,
    plugins: [captureDetails],
    // structured reporting comes from the captured details — the default
    // reporter (which throws the formatted error) is disabled, and globally
    // installed plugins are isolated out so they cannot interfere.
    noDefaultPlugins: true,
    noGlobalPlugins: true,
  });
  const finish = (): PropertyRunResult<Ts> => {
    const durationMs = performance.now() - startedAt;
    const runDetails = details as fc.RunDetails<[Ts]> | undefined;
    const failed = runDetails?.failed === true;
    const rawCounterexample = failed ? runDetails.counterexample : null;
    // the property wraps ONE arbitrary, so the counterexample tuple's first
    // element is the failing value
    const counterexample = rawCounterexample === null || rawCounterexample === undefined
      ? undefined
      : (rawCounterexample[0] as Ts | undefined);
    const numShrinks = failed ? runDetails.numShrinks : 0;
    const shrinkReport = failed
      ? `[test-utils][property] "${name}" FAILED seed=${seed} cases=${cases} shrunk counterexample=${JSON.stringify(counterexample) ?? "unknown"} numShrinks=${numShrinks}`
      : "";
    if (failed) logLine(shrinkReport);
    return { name, seed, cases, passed: !failed, counterexample, numShrinks, shrinkReport, durationMs };
  };
  // resolve AND rejection both funnel into the structured report: with
  // noDefaultPlugins the assert promise resolves even on property failure;
  // a rejection can only come from plugin setup crashes (beforeAll), which
  // still produce RunDetailsFailurePluginSetup with failed=true.
  return run.then(finish, finish);
}
