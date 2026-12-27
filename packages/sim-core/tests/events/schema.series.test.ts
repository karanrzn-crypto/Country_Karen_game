/**
 * @tst-id TC-0089
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036023
 * @tst-wbs WBS-036023
 * @tst-owner EVT
 * @tst-status active
 *
 * The multi-resolution series records (WBS-036023 acceptance): series
 * without the disclosure field reject in 100% of 10 fixtures; the OHLC
 * fields are required and consistent in 100% of 20 fixtures; all 3
 * resolutions are accepted; a no-trade bucket carries volume exactly 0
 * and nothing is fabricated (AUTO-022).
 */
import { describe, expect, it } from "vitest";
import {
  SERIES_BUCKET_FIELDS,
  SERIES_RESOLUTIONS,
  assertSeriesBucket,
  isSeriesResolution,
  validateSeriesBucket,
} from "../../src/events/schema/series.ts";
import type { SeriesBucket } from "../../src/events/schema/series.ts";

function validBucket(overrides: Partial<SeriesBucket> = {}): SeriesBucket {
  return {
    metricKey: "mkt.settlement.wheat",
    entityId: 7,
    resolution: "weekly",
    bucketStartDay: 49,
    open: 100,
    high: 112,
    low: 96,
    close: 108,
    volume: 1_250.5,
    noTrade: false,
    ...overrides,
  };
}

describe("TC-0089 the multi-resolution series records (WBS-036023)", () => {
  it("the closed resolution table carries exactly 3 values and the shape exactly 10 fields", () => {
    expect(SERIES_RESOLUTIONS).toEqual(["weekly", "monthly", "yearly"]);
    expect(isSeriesResolution("weekly")).toBe(true);
    expect(isSeriesResolution("daily")).toBe(false); // no daily tier — the age windows are 3
    expect(SERIES_BUCKET_FIELDS.length).toBe(10);
  });

  it("accepts all 3 resolutions (the disclosure field present and correct)", () => {
    for (const resolution of SERIES_RESOLUTIONS) {
      const bucket = validBucket({ resolution });
      const report = validateSeriesBucket(bucket);
      expect(report.valid, `resolution ${resolution} must be valid (issues: ${JSON.stringify(report.issues)})`).toBe(true);
      expect(assertSeriesBucket(bucket)).toBe(bucket);
    }
    // a flat-candle window and a no-trade carry window are both legal
    expect(validateSeriesBucket(validBucket({ open: 5, high: 5, low: 5, close: 5 })).valid).toBe(true);
    expect(validateSeriesBucket(validBucket({ noTrade: true, volume: 0 })).valid).toBe(true);
  });

  it("rejects 100% of the 10 fixtures without the disclosure field (missing or invalid resolution)", () => {
    const noDisclosure: Array<{ fixture: unknown; because: string }> = [
      { fixture: { ...validBucket(), resolution: undefined }, because: "resolution undefined" },
      { fixture: (() => { const rest: Record<string, unknown> = { ...validBucket() }; delete rest.resolution; return rest; })(), because: "resolution key absent" },
      { fixture: { ...validBucket(), resolution: "daily" }, because: "invented daily tier" },
      { fixture: { ...validBucket(), resolution: "WEEKLY" }, because: "case-mangled tier" },
      { fixture: { ...validBucket(), resolution: "" }, because: "empty tier" },
      { fixture: { ...validBucket(), resolution: 7 }, because: "numeric tier" },
      { fixture: { ...validBucket(), resolution: null }, because: "null tier" },
      { fixture: { ...validBucket(), resolution: "weekly " }, because: "padded tier" },
      { fixture: { ...validBucket(), bucketStartDay: undefined }, because: "boundary day absent (the disclosure pair is incomplete)" },
      { fixture: { ...validBucket(), bucketStartDay: -1 }, because: "negative boundary day" },
    ];
    expect(noDisclosure.length).toBe(10);
    for (const { fixture, because } of noDisclosure) {
      const report = validateSeriesBucket(fixture);
      expect(report.valid, `the fixture (${because}) must be invalid`).toBe(false);
      expect(report.issues.some((issue) => issue.code === "EVT-SERIES-MISSING-FIELD" || issue.code === "EVT-SERIES-RESOLUTION" || issue.code === "EVT-SERIES-BUCKET-DAY"), because).toBe(true);
      expect(() => assertSeriesBucket(fixture)).toThrow();
    }
  });

  it("requires the OHLC family in 100% of the 20 fixtures (each field individually, plus consistency)", () => {
    const missingOne = (field: "open" | "high" | "low" | "close") => {
      const bucket: Record<string, unknown> = { ...validBucket() };
      delete bucket[field];
      return bucket;
    };
    const fixtures: Array<{ fixture: unknown; code: string; because: string }> = [
      { fixture: missingOne("open"), code: "EVT-SERIES-MISSING-FIELD", because: "open missing" },
      { fixture: missingOne("high"), code: "EVT-SERIES-MISSING-FIELD", because: "high missing" },
      { fixture: missingOne("low"), code: "EVT-SERIES-MISSING-FIELD", because: "low missing" },
      { fixture: missingOne("close"), code: "EVT-SERIES-MISSING-FIELD", because: "close missing" },
      { fixture: validBucket({ open: Number.NaN }), code: "EVT-SERIES-OHLC", because: "NaN open" },
      { fixture: validBucket({ high: Number.POSITIVE_INFINITY }), code: "EVT-SERIES-OHLC", because: "Inf high" },
      { fixture: validBucket({ low: "96" as unknown as number }), code: "EVT-SERIES-OHLC", because: "string low" },
      { fixture: { ...validBucket(), close: null }, code: "EVT-SERIES-OHLC", because: "null close" },
      { fixture: validBucket({ high: 99 }), code: "EVT-SERIES-OHLC", because: "high below open" },
      { fixture: validBucket({ high: 107 }), code: "EVT-SERIES-OHLC", because: "high below close" },
      { fixture: validBucket({ low: 101 }), code: "EVT-SERIES-OHLC", because: "low above open" },
      { fixture: validBucket({ low: 110 }), code: "EVT-SERIES-OHLC", because: "low above close" },
      { fixture: validBucket({ low: 120, high: 110 }), code: "EVT-SERIES-OHLC", because: "low above high" },
      { fixture: validBucket({ volume: -1 }), code: "EVT-SERIES-VOLUME", because: "negative volume" },
      { fixture: validBucket({ volume: Number.NaN }), code: "EVT-SERIES-VOLUME", because: "NaN volume" },
      { fixture: validBucket({ noTrade: true, volume: 3 }), code: "EVT-SERIES-NO-TRADE", because: "no-trade with volume" },
      { fixture: validBucket({ noTrade: "yes" as never }), code: "EVT-SERIES-NO-TRADE", because: "string noTrade" },
      { fixture: validBucket({ metricKey: "" }), code: "EVT-SERIES-METRIC-KEY", because: "empty metric key" },
      { fixture: validBucket({ entityId: -2 }), code: "EVT-SERIES-ENTITY-ID", because: "negative entity id" },
      { fixture: { ...validBucket(), extra: 1 }, code: "EVT-SERIES-UNKNOWN-FIELD", because: "unknown field" },
    ];
    expect(fixtures.length).toBe(20);
    for (const { fixture, code, because } of fixtures) {
      const report = validateSeriesBucket(fixture);
      expect(report.valid, `the fixture (${because}) must be invalid`).toBe(false);
      expect(report.issues.some((issue) => issue.code === code), `${because} reports ${code}`).toBe(true);
      expect(() => assertSeriesBucket(fixture)).toThrow();
    }
    // a non-object rejects with the family error too
    expect(validateSeriesBucket("bucket").issues[0]?.code).toBe("EVT-SERIES-NOT-OBJECT");
  });
});
