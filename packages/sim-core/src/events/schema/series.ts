/**
 * packages/sim-core/src/events/schema/series.ts — the multi-resolution
 * history series record (WBS-036023, EVT#multi-resolution, AUTO-057,
 * DEC-036, RISK-026).
 *
 * A series bucket is ONE row of the historical archive's OHLC/volume
 * store at ONE of the EXACTLY 3 resolutions (weekly / monthly / yearly —
 * the age-window tiers of the frozen EVT spec, State/Multi-resolution).
 * The DISCLOSURE INVARIANT — "0 series without a resolution disclosure
 * field" — is enforced by the validator: every bucket carries its
 * resolution AND its bucket boundary day, so a chart can never silently
 * change resolution and mislead (the reason the field exists at all).
 *
 * OHLC/volume semantics (the spec's aggregation rules are the P25
 * engine's job — the aggregation MATH is excluded per the task
 * boundary, WBS-036055 is the later property gate): open/high/low/close
 * are finite float64 with high >= max(open, close) and low <=
 * min(open, close); volume is a finite float64 >= 0. A no-trade bucket
 * carries the previous close with volume EXACTLY 0 and the noTrade flag
 * set — no candle and no volume is ever fabricated (AUTO-022).
 *
 * The stable persistence id of a bucket is the quadruple (metricKey,
 * entityId, resolution, bucketStartDay) — the EVT spec, State/Save
 * persistence group 3.
 *
 * Determinism: pure functions — no clock, no randomness.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { stringifyUnknown } from "./event.ts";

/** The closed resolution table — EXACTLY 3 values (the age-window tiers). */
export const SERIES_RESOLUTIONS = ["weekly", "monthly", "yearly"] as const;

export type SeriesResolution = (typeof SERIES_RESOLUTIONS)[number];

const RESOLUTION_SET: ReadonlySet<string> = new Set<string>(SERIES_RESOLUTIONS);

const MAX_U32 = 0xffff_ffff;
const MAX_SAFE_INTEGER = 0x1f_ffff_ffff_ffff; // 2^53 - 1

/**
 * One OHLC/volume bucket of one metric for one entity at one resolution.
 * EXACTLY 10 fields (the frozen series shape).
 */
export interface SeriesBucket {
  /** The metric key (a data-driven metric name, e.g. a market metric). */
  readonly metricKey: string;
  /** The entity the series belongs to (a stable u32 id). */
  readonly entityId: number;
  /** The MANDATORY disclosure field — one of the exactly-3 resolutions. */
  readonly resolution: SeriesResolution;
  /** The bucket boundary day (the aggregation window's start). */
  readonly bucketStartDay: number;
  /** The window's first value (finite float64). */
  readonly open: number;
  /** The window's highest value (>= open and >= close). */
  readonly high: number;
  /** The window's lowest value (<= open and <= close). */
  readonly low: number;
  /** The window's last value (finite float64). */
  readonly close: number;
  /** The window's total volume (finite float64 >= 0; 0 when noTrade). */
  readonly volume: number;
  /** The "no trade" label — carries the close, fabricates nothing. */
  readonly noTrade: boolean;
}

/** The EXACTLY-10 frozen field names of the series shape. */
export const SERIES_BUCKET_FIELDS = [
  "metricKey",
  "entityId",
  "resolution",
  "bucketStartDay",
  "open",
  "high",
  "low",
  "close",
  "volume",
  "noTrade",
] as const;

/** One named series validation problem (never a bare string). */
export interface SeriesIssue {
  readonly code:
    | "EVT-SERIES-NOT-OBJECT"
    | "EVT-SERIES-UNKNOWN-FIELD"
    | "EVT-SERIES-MISSING-FIELD"
    | "EVT-SERIES-METRIC-KEY"
    | "EVT-SERIES-ENTITY-ID"
    | "EVT-SERIES-RESOLUTION"
    | "EVT-SERIES-BUCKET-DAY"
    | "EVT-SERIES-OHLC"
    | "EVT-SERIES-VOLUME"
    | "EVT-SERIES-NO-TRADE";
  readonly path: string;
  readonly message: string;
}

/** The series validation report — every problem is reported. */
export interface SeriesValidationReport {
  readonly valid: boolean;
  readonly issues: readonly SeriesIssue[];
}

/** Is a value one of the exactly-3 resolutions? (boundary helper) */
export function isSeriesResolution(value: unknown): value is SeriesResolution {
  return typeof value === "string" && RESOLUTION_SET.has(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Validate one unknown value as a SeriesBucket. The shape check is EXACT
 * (unknown fields reject, missing fields reject); the resolution field
 * is MANDATORY (the disclosure invariant — 10 fixtures without it reject
 * in the suite); the OHLC family is REQUIRED and internally consistent;
 * a noTrade bucket carries volume EXACTLY 0.
 */
export function validateSeriesBucket(bucket: unknown): SeriesValidationReport {
  const issues: SeriesIssue[] = [];
  if (typeof bucket !== "object" || bucket === null || Array.isArray(bucket)) {
    issues.push({
      code: "EVT-SERIES-NOT-OBJECT",
      path: "bucket",
      message: `a series bucket must be a plain object with exactly ${SERIES_BUCKET_FIELDS.length} fields, got ${typeof bucket}`,
    });
    return { valid: false, issues };
  }
  const record = bucket as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!SERIES_BUCKET_FIELDS.includes(key as (typeof SERIES_BUCKET_FIELDS)[number])) {
      issues.push({
        code: "EVT-SERIES-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the series shape is frozen to exactly ${SERIES_BUCKET_FIELDS.length} fields`,
      });
    }
  }
  for (const field of SERIES_BUCKET_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "EVT-SERIES-MISSING-FIELD",
        path: field,
        message: `mandatory field "${field}" is missing — a bucket without its resolution disclosure is exactly the misleading chart the invariant forbids`,
      });
    }
  }
  if (
    record.metricKey !== undefined &&
    (typeof record.metricKey !== "string" || record.metricKey.length === 0 || record.metricKey.length > 64)
  ) {
    issues.push({
      code: "EVT-SERIES-METRIC-KEY",
      path: "metricKey",
      message: `the metric key must be a non-empty string of at most 64 chars, got ${stringifyUnknown(record.metricKey)}`,
    });
  }
  if (
    record.entityId !== undefined &&
    (typeof record.entityId !== "number" || !Number.isInteger(record.entityId) || record.entityId < 0 || record.entityId > MAX_U32)
  ) {
    issues.push({
      code: "EVT-SERIES-ENTITY-ID",
      path: "entityId",
      message: `the entity id must be a stable u32, got ${String(record.entityId)}`,
    });
  }
  // the MANDATORY disclosure field
  if (record.resolution !== undefined && !isSeriesResolution(record.resolution)) {
    issues.push({
      code: "EVT-SERIES-RESOLUTION",
      path: "resolution",
      message: `unknown resolution ${stringifyUnknown(record.resolution)} (closed table of exactly ${SERIES_RESOLUTIONS.length}: ${SERIES_RESOLUTIONS.join(", ")})`,
    });
  }
  if (
    record.bucketStartDay !== undefined &&
    (typeof record.bucketStartDay !== "number" || !Number.isInteger(record.bucketStartDay) || record.bucketStartDay < 0 || record.bucketStartDay > MAX_SAFE_INTEGER)
  ) {
    issues.push({
      code: "EVT-SERIES-BUCKET-DAY",
      path: "bucketStartDay",
      message: `the bucket boundary day must be an integer in [0, 2^53-1], got ${String(record.bucketStartDay)}`,
    });
  }
  // the OHLC family — required and consistent
  const open = record.open;
  const high = record.high;
  const low = record.low;
  const close = record.close;
  if (!isFiniteNumber(open) || !isFiniteNumber(high) || !isFiniteNumber(low) || !isFiniteNumber(close)) {
    issues.push({
      code: "EVT-SERIES-OHLC",
      path: "open/high/low/close",
      message: `the four OHLC fields are required finite float64s, got [${String(open)}, ${String(high)}, ${String(low)}, ${String(close)}]`,
    });
  } else if (high < open || high < close || low > open || low > close || high < low) {
    issues.push({
      code: "EVT-SERIES-OHLC",
      path: "open/high/low/close",
      message: `inconsistent OHLC window: high ${high} must be >= open ${open} and close ${close}, low ${low} must be <= both (got [${open}, ${high}, ${low}, ${close}])`,
    });
  }
  if (record.volume !== undefined && (!isFiniteNumber(record.volume) || record.volume < 0)) {
    issues.push({
      code: "EVT-SERIES-VOLUME",
      path: "volume",
      message: `the volume must be a finite float64 >= 0, got ${String(record.volume)}`,
    });
  }
  if (record.noTrade !== undefined && typeof record.noTrade !== "boolean") {
    issues.push({
      code: "EVT-SERIES-NO-TRADE",
      path: "noTrade",
      message: `the no-trade label is a boolean, got ${String(record.noTrade)}`,
    });
  }
  if (record.noTrade === true && isFiniteNumber(record.volume) && record.volume !== 0) {
    issues.push({
      code: "EVT-SERIES-NO-TRADE",
      path: "noTrade",
      message: `a no-trade bucket carries volume EXACTLY 0 (the previous close is carried, nothing is fabricated — AUTO-022), got ${String(record.volume)}`,
    });
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Assert one bucket — throws the FIRST named issue as a typed boundary
 * error (E-CORRUPT class).
 */
export function assertSeriesBucket(bucket: SeriesBucket | unknown): SeriesBucket {
  const report = validateSeriesBucket(bucket);
  if (!report.valid) {
    const first = report.issues[0] as SeriesIssue;
    throw new CorruptInputError(
      first.code,
      `series bucket rejected (${first.code} at ${first.path}): ${first.message}${report.issues.length > 1 ? ` — plus ${report.issues.length - 1} more issue(s)` : ""}`,
    );
  }
  return bucket as SeriesBucket;
}
