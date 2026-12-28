/**
 * @tst-id TC-0423
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA,PT
 * @tst-requirement WBS-008048
 * @tst-wbs WBS-008048
 * @tst-owner GEO
 * @tst-status active
 *
 * Committed settlement dataset locks (WBS-008048 acceptance):
 *
 *  - "Dataset has 0 settlements without a parent province ID": every row
 *    carries a parentProvinceId that is a province neId of the COMMITTED
 *    provinces dataset (the existing-province rule);
 *  - "100% of rows carry source and confidence fields": source
 *    {dataset, version, neId} + confidence on every row;
 *  - "point-in-province result matches the spatial index for 100% of
 *    rows": a FRESHLY built WBS-008050 index over the committed provinces
 *    (provinceId = neId) re-answers every row coordinate and must agree
 *    with the stored parent in 100% of cases; an independent even-odd
 *    brute-force scan agrees on a 500-row seeded sample;
 *  - the record-model re-lock: the whole dataset re-passes the WBS-008049
 *    validator (exactly-one parent, monotonic ids 1..N);
 *  - the exclusion ledger: the 21 source points that resolved no parent
 *    are documented in the validation report with name + coordinates +
 *    reason (the at-sea nearest-province fallback is out of scope);
 *  - geometry locks: 100% Point geometries (0 footprint records — the
 *    0-footprint-without-bbox acceptance holds), contiguous settlement
 *    ids, unique nameKeys, and real-world spot parents (Tehran, Rome).
 */
import { describe, expect, it } from "vitest";
import {
  loadProvinces,
  loadSettlements,
  loadReport,
  type ProvinceFeature,
  type SettlementFeature,
} from "./geo-data-helper.ts";
import { buildSpatialIndex, validateSettlementBatch } from "../src/index.ts";
import { createSeededPrng, fnv1a32 } from "@farmandeh/test-utils";

interface SettlementsReport {
  acceptance: {
    sourceFeatureCount: number;
    datasetFeatureCount: number;
    withoutParentProvinceId: number;
    withoutSourceField: number;
    withoutConfidenceField: number;
    pass: boolean;
  };
  excludedUnassigned: {
    neId: number | null;
    name: string | null;
    admin: string | null;
    featureClass: string | null;
    lon: number | null;
    lat: number | null;
    reason: string;
  }[];
  stats: {
    assigned: number;
    excludedUnassigned: number;
    distinctParentProvinces: number;
    bySourceFeatureClass: Record<string, number>;
  };
}

function loadSettlementsReport(): SettlementsReport {
  return loadReport("settlements-validation") as SettlementsReport;
}

describe("TC-0423 settlement dataset locks (WBS-008048)", () => {
  // shared caches: one index build, one provinces load
  let cachedIndex: ReturnType<typeof buildSpatialIndex> | null = null;
  let cachedProvinces: ProvinceFeature[] | null = null;
  function indexOverProvinces() {
    if (!cachedIndex || !cachedProvinces) {
      const provinces = loadProvinces().filter((f) => f.geometry);
      const features = provinces.map((f) => ({
        provinceId: f.properties.neId,
        geometry: f.geometry!,
      }));
      cachedIndex = buildSpatialIndex(features);
      cachedProvinces = provinces;
    }
    return { index: cachedIndex, provinces: cachedProvinces! };
  }

  it("has 0 settlements without a parent province ID (and every parent exists)", () => {
    const settlements = loadSettlements();
    const { provinces } = indexOverProvinces();
    expect(settlements.length).toBe(7321);
    const provinceIds = new Set(provinces.map((f) => f.properties.neId));
    let withoutParent = 0;
    let unknownParent = 0;
    for (const f of settlements) {
      if (f.properties.parentProvinceId == null) withoutParent++;
      else if (!provinceIds.has(f.properties.parentProvinceId)) unknownParent++;
    }
    expect(withoutParent).toBe(0);
    expect(unknownParent).toBe(0);
    // the build report agrees
    const report = loadSettlementsReport();
    expect(report.acceptance.withoutParentProvinceId).toBe(0);
    expect(report.acceptance.datasetFeatureCount).toBe(7321);
    expect(report.acceptance.sourceFeatureCount).toBe(7342);
  }, 120000);

  it("carries source and confidence fields on 100% of rows", () => {
    const settlements = loadSettlements();
    let missing = 0;
    for (const f of settlements) {
      const s = f.properties.source;
      const ok =
        typeof s?.dataset === "string" && s.dataset.length > 0 &&
        typeof s?.version === "string" && s.version.length > 0 &&
        Number.isInteger(s?.neId) &&
        typeof f.properties.confidence === "string" && f.properties.confidence.length > 0;
      if (!ok) missing++;
    }
    expect(missing).toBe(0);
    // the pinned source identity: Natural Earth 5.1.2, documented confidence
    const first = settlements[0]!.properties;
    expect(first.source.dataset).toBe("ne_10m_populated_places_simple");
    expect(first.source.version).toBe("5.1.2");
    expect(settlements.every((f) => f.properties.confidence === "documented")).toBe(true);
    const report = loadSettlementsReport();
    expect(report.acceptance.withoutSourceField).toBe(0);
    expect(report.acceptance.withoutConfidenceField).toBe(0);
  });

  it("CROSS-CHECK: the point-in-province result matches the spatial index for 100% of rows", () => {
    const settlements = loadSettlements();
    const { index } = indexOverProvinces();
    expect(index.ok).toBe(true);
    if (!index.ok) return;
    let mismatches = 0;
    for (const f of settlements) {
      const [lon, lat] = f.geometry!.coordinates;
      const q = index.index.queryProvinceAt(lon, lat);
      expect(q.ok).toBe(true);
      if (!q.ok) return;
      if (q.provinceId !== f.properties.parentProvinceId) {
        mismatches++;
        if (mismatches <= 5) {
          console.error(
            `[TC-0423] MISMATCH ${f.properties.name}: index=${q.provinceId} stored=${f.properties.parentProvinceId}`,
          );
        }
      }
    }
    expect(mismatches).toBe(0);
  }, 240000);

  it("CROSS-CHECK: an independent even-odd scan agrees on a 500-row seeded sample", () => {
    const settlements = loadSettlements();
    const { provinces } = indexOverProvinces();
    const rng = createSeededPrng(fnv1a32("TC-0423-brute-sample"));
    // compact independent point-in-province (bbox prefilter + even-odd)
    const contains = (geometry: { type: string; coordinates: unknown }, lon: number, lat: number): boolean => {
      const parts = geometry.type === "Polygon" ? [geometry.coordinates] : (geometry.coordinates as number[][][][]);
      for (const rings of parts as number[][][][]) {
        let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
        for (const ring of rings) {
          for (const v of ring) {
            if (v[0]! < west) west = v[0]!;
            if (v[0]! > east) east = v[0]!;
            if (v[1]! < south) south = v[1]!;
            if (v[1]! > north) north = v[1]!;
          }
        }
        if (lon < west || lon > east || lat < south || lat > north) continue;
        let inside = false;
        const outer = rings[0]!;
        for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
          const xi = outer[j]![0]!;
          const yi = outer[j]![1]!;
          const xj = outer[i]![0]!;
          const yj = outer[i]![1]!;
          if ((yi > lat) !== (yj > lat) && lon < xi + ((lat - yi) * (xj - xi)) / (yj - yi)) {
            inside = !inside;
          }
        }
        if (!inside) continue;
        let inHole = false;
        for (let h = 1; h < rings.length; h++) {
          const ring = rings[h]!;
          let holeInside = false;
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const xi = ring[j]![0]!;
            const yi = ring[j]![1]!;
            const xj = ring[i]![0]!;
            const yj = ring[i]![1]!;
            if ((yi > lat) !== (yj > lat) && lon < xi + ((lat - yi) * (xj - xi)) / (yj - yi)) {
              holeInside = !holeInside;
            }
          }
          if (holeInside) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
      return false;
    };
    let checked = 0;
    for (let i = 0; i < 500; i++) {
      const f = settlements[rng.int(settlements.length)]!;
      const [lon, lat] = f.geometry!.coordinates;
      const hit = provinces.find(
        (p) => p.geometry && contains(p.geometry, lon, lat),
      );
      const expected = hit ? hit.properties.neId : null;
      expect(f.properties.parentProvinceId, `${f.properties.name} (${lon}, ${lat})`).toBe(expected);
      checked++;
    }
    expect(checked).toBe(500);
  }, 240000);

  it("re-passes the WBS-008049 record model over the whole dataset", () => {
    const settlements = loadSettlements();
    const { provinces } = indexOverProvinces();
    const knownProvinceIds = provinces.map((f) => f.properties.neId);
    const inputs = settlements.map((f) => ({
      settlementId: f.properties.settlementId,
      nameKey: f.properties.nameKey,
      class: f.properties.class,
      point: { lon: f.geometry!.coordinates[0]!, lat: f.geometry!.coordinates[1]! },
      parentProvinceIds: [f.properties.parentProvinceId],
    }));
    const batch = validateSettlementBatch(inputs, { knownProvinceIds });
    expect(batch.ok, batch.ok ? "" : JSON.stringify(batch.error)).toBe(true);
    if (batch.ok) {
      expect(batch.records.length).toBe(7321);
      expect(batch.records.every((r, i) => r.settlementId === i + 1)).toBe(true);
    }
  }, 240000);

  it("documents the 21 excluded unassignable points in the validation report", () => {
    const report = loadSettlementsReport();
    expect(report.excludedUnassigned.length).toBe(21);
    expect(report.stats.assigned).toBe(7321);
    expect(report.stats.excludedUnassigned).toBe(21);
    // every excluded row is fully documented (name + coords + reason)
    for (const row of report.excludedUnassigned) {
      expect(typeof row.name === "string" && row.name.length > 0).toBe(true);
      expect(row.reason.length).toBeGreaterThan(0);
      expect(Number.isFinite(row.lon)).toBe(true);
      expect(Number.isFinite(row.lat)).toBe(true);
    }
    // the 3 Antarctica scientific stations are among them
    const names = report.excludedUnassigned.map((r) => r.name);
    expect(names).toContain("Capitan Arturo Prat Station");
    expect(names).toContain("Marambio Base");
    expect(names).toContain("Zucchelli Station");
  });

  it("has 100% Point geometries, contiguous ids and unique nameKeys", () => {
    const settlements = loadSettlements();
    expect(settlements.every((f) => f.geometry?.type === "Point")).toBe(true);
    // 0 footprint records — the 0-footprint-without-bbox acceptance holds
    expect(settlements.filter((f) => f.geometry?.type !== "Point").length).toBe(0);
    // contiguous monotonic ids 1..N (assigned after exclusion, source order)
    for (let i = 0; i < settlements.length; i++) {
      expect(settlements[i]!.properties.settlementId).toBe(i + 1);
    }
    // unique nameKeys
    const keys = new Set(settlements.map((f) => f.properties.nameKey));
    expect(keys.size).toBe(settlements.length);
    // unique source neIds (identity preserved from the pinned blob)
    const neIds = new Set(settlements.map((f) => f.properties.source.neId));
    expect(neIds.size).toBe(settlements.length);
  });

  it("locks real-world spot parents (Tehran, Rome) and the parent spread", () => {
    const settlements = loadSettlements();
    const { provinces } = indexOverProvinces();
    const byName = new Map(provinces.map((p) => [`${p.properties.name}|${p.properties.admin}`, p.properties.neId]));
    const spot = (name: string, admin: string): SettlementFeature | undefined =>
      settlements.find((f) => f.properties.name === name && f.properties.admin0 === admin);
    const tehran = spot("Tehran", "Iran");
    expect(tehran).toBeDefined();
    expect(tehran?.properties.parentProvinceId).toBe(byName.get("Tehran|Iran"));
    // the settlement row carries the English exonym "Rome"; its parent is
    // the Metropolitan City of Roma province
    const rome = spot("Rome", "Italy");
    expect(rome).toBeDefined();
    expect(rome?.properties.parentProvinceId).toBe(byName.get("Roma|Italy"));
    // the report's parent spread and the feature-class census (source
    // counts minus the excluded unassignable rows)
    const report = loadSettlementsReport();
    expect(report.stats.distinctParentProvinces).toBe(2783);
    expect(report.stats.bySourceFeatureClass["Admin-1 capital"]).toBe(2253);
    expect(report.stats.bySourceFeatureClass["Populated place"]).toBe(4709);
    expect(report.stats.bySourceFeatureClass["Scientific station"]).toBe(37);
    expect(report.stats.bySourceFeatureClass["Admin-0 capital"]).toBe(202);
  }, 120000);
});
