/**
 * packages/test-utils/src/perf/hooks.ts — performance hook wrapper for
 * timing and memory samples (WBS-006038).
 *
 * Records, per wrapped call: the measured operation time (ms), the process
 * memory (MB) and the wall-clock time (ms) — the three measurement types of
 * the WBS acceptance — and forwards every sample to a registered sink (the
 * PRF budget tooling owns budgets and gates; this module only records and
 * forwards, TST#performance-hooks rule 4).
 *
 * The eight hook ids and units mirror the TST.013 hook catalogue exactly
 * (hook.tickTime … hook.marketClearTime); units are fixed per hook and a
 * sample without a unit is never emitted.
 *
 * MEMORY SAMPLING CADENCE (overhead engineering, WBS-006038 budget): reading
 * process.memoryUsage() costs microseconds and, next to an inlined workload,
 * also deoptimises the wrapped call path — measured at ~7% overhead on a
 * 150 µs operation when read on EVERY call. Every sample therefore carries a
 * memoryMb value that is re-read from the process at a configurable cadence
 * (default every 16 calls ≈ every few ms of wrapped work; soak/long-run
 * consumers read the TREND, which is unaffected) and served from cache in
 * between. All three measurement types are present on every sample.
 */

/** The 8 hook ids of TST.013, with fixed units. */
export const PERF_HOOK_CATALOG = [
  { hook: "hook.tickTime", unit: "ms", layer: "integration/long-run" },
  { hook: "hook.systemTime", unit: "ms", layer: "integration" },
  { hook: "hook.aiTime", unit: "ms", layer: "ai-behaviour" },
  { hook: "hook.memory", unit: "MB", layer: "long-run (soak)" },
  { hook: "hook.saveTime", unit: "s", layer: "save/load" },
  { hook: "hook.loadTime", unit: "s", layer: "save/load" },
  { hook: "hook.frameTime", unit: "ms", layer: "ui-workflows (E2E)" },
  { hook: "hook.marketClearTime", unit: "ms", layer: "economic-reconciliation" },
] as const;

export type PerfHookId = (typeof PERF_HOOK_CATALOG)[number]["hook"];
export type PerfUnit = "ms" | "s" | "MB" | "FPS";

/** One recorded sample — all three measurement types per call. */
export interface PerfSample {
  /** Which hook produced the sample (one of the 8). */
  hook: PerfHookId;
  /** The measured operation duration (ms — the hook's own metric). */
  measuredMs: number;
  /**
   * Process JS heap at sampling time (MB). Re-read from the process every
   * `memorySampleEvery` calls and cached in between (see module docstring);
   * every sample carries a value.
   */
  memoryMb: number;
  /** Wall-clock time of the wrapped call (ms) — includes hook overhead. */
  wallTimeMs: number;
  /** Fixed unit of the hook (informational for consumers). */
  unit: PerfUnit;
  /** Call sequence number within the wrapper instance. */
  sequence: number;
}

export interface PerfHooks {
  /** Wrap a function so each call records a sample on the given hook. */
  wrap<T extends (...args: never[]) => unknown>(hookId: PerfHookId, fn: T): T;
  /** All samples recorded so far by this wrapper instance. */
  samples(): readonly PerfSample[];
  /** How many samples were recorded. */
  get sampleCount(): number;
  /** Replace the sink (there is exactly one active sink at a time). */
  registerSink(sink: SampleSink): void;
}

const HOOK_UNITS: Record<PerfHookId, PerfUnit> = {
  "hook.tickTime": "ms",
  "hook.systemTime": "ms",
  "hook.aiTime": "ms",
  "hook.memory": "MB",
  "hook.saveTime": "s",
  "hook.loadTime": "s",
  "hook.frameTime": "ms",
  "hook.marketClearTime": "ms",
};

/** Sample sink — PRF budget tooling registers one; default is a no-op. */
export type SampleSink = (sample: PerfSample) => void;

/** Default memory re-read cadence (see module docstring; >= 1). */
export const DEFAULT_MEMORY_SAMPLE_EVERY = 16;

export interface PerfHooksOptions {
  /** Sample sink — PRF budget tooling registers one; default is a no-op. */
  sink?: SampleSink;
  /**
   * Re-read process memory every N calls (default 16; 1 = every call).
   * Values below 1 are rejected.
   */
  memorySampleEvery?: number;
}

export class PerfConfigError extends RangeError {
  constructor(message: string) {
    super(`PerfConfigError: ${message}`);
    this.name = "PerfConfigError";
  }
}

function heapMb(): number {
  const usage = process.memoryUsage();
  return usage.heapUsed / 1048576;
}

export function createPerfHooks(options: PerfHooksOptions = {}): PerfHooks {
  const cadence = options.memorySampleEvery ?? DEFAULT_MEMORY_SAMPLE_EVERY;
  if (!Number.isInteger(cadence) || cadence < 1) {
    throw new PerfConfigError(`memorySampleEvery must be a positive integer, got ${String(options.memorySampleEvery)}`);
  }
  let sequence = 0;
  const recorded: PerfSample[] = [];
  let activeSink = options.sink ?? (() => {});
  let cachedMemoryMb = heapMb();

  return {
    wrap<T extends (...args: never[]) => unknown>(hookId: PerfHookId, fn: T): T {
      const unit = HOOK_UNITS[hookId];
      return ((...args: never[]) => {
        // 3 timer reads per call (WBS-006038 overhead budget): wallStart,
        // opStart, opEnd. The memory re-read happens BETWEEN wallStart and
        // opStart, so it loads the WALL time (as it should — it is part of
        // the wrapped call) but never pollutes the MEASURED operation time.
        const wallStart = performance.now();
        let memoryMb = cachedMemoryMb;
        if (sequence % cadence === 0) {
          memoryMb = heapMb();
          cachedMemoryMb = memoryMb;
        }
        const opStart = performance.now();
        const result = fn(...args);
        const opEnd = performance.now();
        const measuredMs = opEnd - opStart;
        const wallTimeMs = opEnd - wallStart;
        sequence += 1;
        const sample: PerfSample = {
          hook: hookId,
          measuredMs,
          memoryMb,
          wallTimeMs,
          unit,
          sequence,
        };
        recorded.push(sample);
        activeSink(sample);
        return result;
      }) as T;
    },
    samples(): readonly PerfSample[] {
      return recorded;
    },
    get sampleCount(): number {
      return recorded.length;
    },
    registerSink(newSink: SampleSink): void {
      activeSink = newSink;
    },
  };
}
