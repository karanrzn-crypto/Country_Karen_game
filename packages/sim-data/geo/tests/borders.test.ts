/**
 * @tst-id TC-0424
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA,PT
 * @tst-requirement WBS-008027
 * @tst-wbs WBS-008027
 * @tst-owner GEO
 * @tst-status active
 *
 * Country border dissolve + the GEO.017 shared-border consistency check
 * (WBS-008027 acceptance):
 *
 * SYNTHETIC FIXTURES (the algorithm, every ledger path):
 *  - two same-country squares dissolve into one rectangle (the shared edge
 *    cancels; RFC 7946 winding);
 *  - two different-country squares keep the shared border on BOTH sides and
 *    the GEO.017 check passes with exactly 1 shared edge;
 *  - an enclave country becomes a hole in the surrounding country;
 *  - an open channel between two countries flags the gap rule and the empty
 *    side classifies as ocean-connected water (kept as coastline);
 *  - an enclosed lake shore shared by two provinces of one country classifies
 *    as enclosed-lake with the covering lake srcId (and, without hydrography
 *    evidence and over the sliver bound, as REQUIRES-RULE);
 *  - wrong input winding is a typed refusal (the face rule needs territory
 *    on the right);
 *  - determinism: two runs produce identical output;
 *  - the excluded-countries option removes the feature and ledgers the row.
 *
 * DATASET LOCKS (the committed artifacts, manifest sha256-verified):
 *  - re-derivation: dissolve(committed provinces) reproduces the committed
 *    borders.geojson byte-for-byte;
 *  - acceptance 1: 252 features, 0 without a source record;
 *  - acceptance 3 (GEO.017): all 68,555 province-level inter-country border
 *    edges appear identically in the country dataset — 0 mismatches;
 *  - the gap ledger: 71 rows, every one kept-as-coastline with evidence
 *    (68 ocean-connected, 2 enclosed channel slivers, 1 enclosed
 *    hydrography-traced water), 0 REQUIRES-RULE;
 *  - the topology re-run over the country dataset: 0 overlaps, every
 *    residual gap-rule edge traced to a ledger row;
 *  - spot locks: Iran 31 provinces / authalic area, South Africa's Lesotho
 *    hole, Italy's two enclave holes (Vatican + San Marino), Antarctica
 *    excluded per spec ASM-GEO-01.
 */
import { describe, expect, it } from "vitest";
import {
  collectIntercountryBorderEdges,
  dissolveProvincesByCountry,
  POCKET_SLIVER_MAX_KM2,
  validateBorderDataset,
  validateSharedBorders,
  type BorderProvinceFeature,
  type CountryBorderDatasetFeature,
} from "../src/index.ts";
import { validateTopology } from "../src/index.ts";
import { authalicPolygonAreaKm2, type GeoJsonPolygonGeometry } from "../src/measure.ts";
import { loadBorders, loadHydrography, loadProvinces, loadReport } from "./geo-data-helper.ts";

// ---------------------------------------------------------------------------
// synthetic helpers
// ---------------------------------------------------------------------------

/** Ensure CW winding (negative shoelace) and explicit closure — the
 * Natural Earth convention (outer rings CW, first == last). */
function cw(points: [number, number][]): [number, number][] {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  const ordered = a > 0 ? points.slice().reverse() : points;
  return [...ordered, ordered[0]!];
}
/** Ensure CCW winding (positive shoelace, holes) and explicit closure. */
function ccw(points: [number, number][]): [number, number][] {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  const ordered = a < 0 ? points.slice().reverse() : points;
  return [...ordered, ordered[0]!];
}

function polygon(rings: number[][][]): GeoJsonPolygonGeometry {
  return { type: "Polygon", coordinates: rings };
}

function province(id: number, name: string, country: string, geometry: GeoJsonPolygonGeometry): BorderProvinceFeature {
  return { provinceId: id, name, country, geometry };
}

const SQ_A: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const SQ_B: [number, number][] = [[1, 0], [2, 0], [2, 1], [1, 1]];

describe("TC-0424 borders dissolve — synthetic fixtures (WBS-008027)", () => {
  it("cancels the shared edge of two same-country provinces into one rectangle", () => {
    const res = dissolveProvincesByCountry([
      province(1, "West", "Xland", polygon([cw(SQ_A)])),
      province(2, "East", "Xland", polygon([cw(SQ_B)])),
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.countries).toHaveLength(1);
    const c = res.countries[0]!;
    expect(c.countryKey).toBe("Xland");
    expect(c.provinceCount).toBe(2);
    expect(c.geometry.type).toBe("Polygon");
    const ring = (c.geometry as { coordinates: number[][][] }).coordinates[0]!;
    // the dissolved rectangle keeps the shared-edge endpoints as (collinear)
    // source vertices — R7 removes no coordinates: (0,0) (1,0) (2,0) (2,1)
    // (1,1) (0,1) + closure = 7 positions, CCW
    expect(ring).toHaveLength(7);
    const xs = ring.map((p) => p[0]).sort((a, b) => (a ?? 0) - (b ?? 0));
    const ys = ring.map((p) => p[1]).sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(xs).toEqual([0, 0, 0, 1, 1, 2, 2]);
    expect(ys).toEqual([0, 0, 0, 0, 1, 1, 1]);
    let area = 0;
    for (let i = 0; i < ring.length - 1; i++) area += ring[i]![0]! * ring[i + 1]![1]! - ring[i + 1]![0]! * ring[i]![1]!;
    expect(area / 2).toBeGreaterThan(0); // RFC 7946: outer CCW
    expect(res.stats.interiorEdgeCount).toBe(1);
    expect(res.stats.gapEdgeCount).toBe(0);
  });

  it("keeps the shared border of two countries on both sides and passes GEO.017", () => {
    const features = [
      province(1, "West", "Xland", polygon([cw(SQ_A)])),
      province(2, "East", "Yland", polygon([cw(SQ_B)])),
    ];
    const res = dissolveProvincesByCountry(features);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.countries).toHaveLength(2);
    expect(res.stats.borderEdgeCount).toBe(1);
    const expected = collectIntercountryBorderEdges(features);
    expect(expected).toHaveLength(1);
    const report = validateSharedBorders(
      res.countries.map((c) => ({ countryKey: c.countryKey, geometry: c.geometry })),
      expected,
    );
    expect(report.pass).toBe(true);
    expect(report.mismatchCount).toBe(0);
    expect(report.sharedBorderEdgeCount).toBe(1);
  });

  it("turns an enclave country into a hole ring of the surrounding country", () => {
    // outer (0,0)-(10,10) with hole (4,4)-(6,6); the enclave fills the hole
    const outer: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const hole: [number, number][] = [[4, 4], [6, 4], [6, 6], [4, 6]];
    const holeCcw = ccw(hole); // holes CCW per the contract
    const enclave: [number, number][] = [[4, 4], [6, 4], [6, 6], [4, 6]];
    const res = dissolveProvincesByCountry([
      province(1, "Big", "Surrounder", polygon([cw(outer), holeCcw])),
      province(2, "Enclave", "Enclavia", polygon([cw(enclave)])),
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.countries).toHaveLength(2);
    const sur = res.countries.find((c) => c.countryKey === "Surrounder")!;
    const enc = res.countries.find((c) => c.countryKey === "Enclavia")!;
    expect(sur).toBeDefined();
    expect(enc).toBeDefined();
    const surParts = sur.geometry.type === "Polygon" ? [sur.geometry.coordinates] : sur.geometry.coordinates;
    expect(surParts[0]!.length).toBe(2); // outer + hole
    const encParts = enc.geometry.type === "Polygon" ? [enc.geometry.coordinates] : enc.geometry.coordinates;
    expect(encParts[0]!.length).toBe(1);
    // hole winding CW (negative), outer CCW (positive)
    const holeRing = surParts[0]![1]!;
    let ha = 0;
    for (let i = 0; i < holeRing.length - 1; i++) ha += holeRing[i]![0]! * holeRing[i + 1]![1]! - holeRing[i + 1]![0]! * holeRing[i]![1]!;
    expect(ha / 2).toBeLessThan(0);
    // the border between them is shared (GEO.017)
    const report = validateSharedBorders(
      res.countries.map((c) => ({ countryKey: c.countryKey, geometry: c.geometry })),
      collectIntercountryBorderEdges([
        province(1, "Big", "Surrounder", polygon([cw(outer), holeCcw])),
        province(2, "Enclave", "Enclavia", polygon([cw(enclave)])),
      ]),
    );
    expect(report.pass).toBe(true);
    expect(report.sharedBorderEdgeCount).toBe(4);
  });

  it("classifies an open channel between two countries as ocean-connected water (kept as coastline)", () => {
    // island of Xland (west) and Yland (east) with a channel open to the sea
    // at both ends; the channel-mouth vertices are junctions so the gap rule
    // fires on the banks' first/last edges
    const west: [number, number][] = [[0, 0], [4, 0], [4, 8], [0, 8]];
    const east: [number, number][] = [[4, 0], [6, 0], [10, 0], [10, 8], [6, 8], [4, 8], [5, 4]];
    const features = [
      province(1, "West", "Xland", polygon([cw(west)])),
      province(2, "East", "Yland", polygon([cw(east)])),
    ];
    const res = dissolveProvincesByCountry(features);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stats.gapEdgeCount).toBeGreaterThanOrEqual(1);
    expect(res.stats.requiresRuleCount).toBe(0);
    for (const row of res.gapLedger) {
      expect(row.disposition).toBe("kept-as-coastline");
      expect(row.emptyFace).toBe("ocean-connected-water");
      expect(row.evidence.length).toBeGreaterThan(0);
    }
    // the shared edge (4,0)-(4,8) is NOT shared here (the countries only
    // touch at the two channel-mouth vertices) — 0 border edges, 0 mismatches
    const report = validateSharedBorders(
      res.countries.map((c) => ({ countryKey: c.countryKey, geometry: c.geometry })),
      collectIntercountryBorderEdges(features),
    );
    expect(report.pass).toBe(true);
  });

  it("classifies an enclosed lake shore as enclosed-lake with the covering srcId", () => {
    // one country, two provinces; the lake hole belongs to the outer
    // province's ring; the island province touches BOTH endpoints of the
    // hole's bottom edge (without traversing it) so the gap rule fires there
    const outer: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const lake: [number, number][] = [[4, 4], [6, 4], [6, 6], [4, 6]];
    const lakeCcw = ccw(lake); // holes CCW
    const island: [number, number][] = [[4, 4], [5, 4.8], [6, 4], [5, 4.2]];
    const features = [
      province(1, "Mainland", "Xland", polygon([cw(outer), lakeCcw])),
      province(2, "Isle", "Xland", polygon([cw(island)])),
    ];
    const lakePolygon = { srcId: "test-lake-0001", class: "lake", geometry: polygon([cw(lake)]) };
    const res = dissolveProvincesByCountry(features, { hydrography: [lakePolygon] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stats.gapEdgeCount).toBeGreaterThanOrEqual(1);
    const enclosed = res.gapLedger.filter((r) => r.emptyFace.startsWith("enclosed"));
    expect(enclosed.length).toBeGreaterThanOrEqual(1);
    for (const row of enclosed) {
      expect(row.disposition).toBe("kept-as-coastline");
      if (row.emptyFace === "enclosed-lake") expect(row.lakeSrcId).toBe("test-lake-0001");
    }
  });

  it("refuses an evidence-less pocket above the sliver bound (REQUIRES-RULE)", () => {
    // a 6x6-degree lake (~440,000 km²) with NO hydrography evidence — the
    // island again touches both endpoints of the hole's bottom edge
    const outer: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const lake: [number, number][] = [[2, 2], [8, 2], [8, 8], [2, 8]];
    const lakeCcw = ccw(lake);
    const island: [number, number][] = [[2, 2], [5, 2.8], [8, 2], [5, 2.4]];
    const res = dissolveProvincesByCountry([
      province(1, "Mainland", "Xland", polygon([cw(outer), lakeCcw])),
      province(2, "Isle", "Xland", polygon([cw(island)])),
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(POCKET_SLIVER_MAX_KM2).toBe(100);
    const refused = res.gapLedger.filter((r) => r.disposition === "REQUIRES-RULE");
    expect(refused.length).toBeGreaterThanOrEqual(1);
    expect(res.stats.requiresRuleCount).toBe(refused.length);
    for (const row of refused) expect(row.emptyFace).toBe("enclosed-pocket");
  });

  it("refuses wrong input winding with a typed error (territory must sit on the right)", () => {
    const ccwSquare: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
    const res = dissolveProvincesByCountry([province(1, "W", "Xland", polygon([ccwSquare]))]);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe("GEO-BORDERS-RING-INVALID");
    expect(res.error.detail).toContain("winding");
  });

  it("refuses an empty country key", () => {
    const res = dissolveProvincesByCountry([province(1, "W", "", polygon([cw(SQ_A)]))]);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe("GEO-BORDERS-EMPTY-COUNTRY");
  });

  it("is deterministic (two runs produce identical JSON)", () => {
    const features = [
      province(1, "West", "Xland", polygon([cw(SQ_A)])),
      province(2, "East", "Yland", polygon([cw(SQ_B)])),
      province(3, "Far", "Zland", polygon([cw([[5, 5], [6, 5], [6, 6], [5, 6]])])),
    ];
    const a = dissolveProvincesByCountry(features);
    const b = dissolveProvincesByCountry(features);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("honours excludedCountries with a ledger row", () => {
    const res = dissolveProvincesByCountry(
      [province(1, "W", "Xland", polygon([cw(SQ_A)])), province(2, "C", "Antarctica", polygon([cw(SQ_B)]))],
      { excludedCountries: { Antarctica: "spec test reason" } },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.countries.map((c) => c.countryKey)).toEqual(["Xland"]);
    expect(res.excludedCountries).toEqual([{ countryKey: "Antarctica", reason: "spec test reason" }]);
  });

  it("flags a tampered country dataset in the GEO.017 check (missing border)", () => {
    const features = [
      province(1, "West", "Xland", polygon([cw(SQ_A)])),
      province(2, "East", "Yland", polygon([cw(SQ_B)])),
    ];
    const expected = collectIntercountryBorderEdges(features);
    const tampered = [{ countryKey: "Xland", geometry: polygon([cw(SQ_A)]) }];
    const report = validateSharedBorders(tampered, expected);
    expect(report.pass).toBe(false);
    expect(report.missingCount).toBe(1);
    expect(report.mismatchCount).toBeGreaterThan(0);
  });

  it("counts a border feature without a source record (acceptance audit)", () => {
    const good: CountryBorderDatasetFeature = {
      countryKey: "Xland",
      name: "Xland",
      provinceCount: 1,
      source: { dataset: "d", version: "1", auditId: "A", derivation: "r7" },
      confidence: "documented",
      geometry: { type: "Polygon", coordinates: [ccw(SQ_A)] },
    };
    const bad = { ...good, source: { dataset: "", version: "1", auditId: "A", derivation: "r7" } };
    expect(validateBorderDataset([good]).pass).toBe(true);
    expect(validateBorderDataset([bad]).withoutSource).toBe(1);
    expect(validateBorderDataset([bad]).pass).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// dataset locks (committed artifacts)
// ---------------------------------------------------------------------------

interface BordersReport {
  acceptance: {
    borderFeatureCount: number;
    withoutSourceRecord: number;
    claimsRowCount: number;
    claimsWithoutSourceOrNone: number;
    sharedBorderEdgeCount: number;
    sharedBorderMismatches: number;
    geo017Pass: boolean;
    pass: boolean;
  };
  stats: {
    countryCount: number;
    interiorEdgeCount: number;
    borderEdgeCount: number;
    coastEdgeCount: number;
    gapEdgeCount: number;
    keptAsCoastlineCount: number;
    requiresRuleCount: number;
  };
  geo017: { sharedBorderEdgeCount: number; mismatchCount: number };
  countryTopologyRerun: { residualGapEdgeCount: number; allResidualTraced: boolean; counts: Record<string, number> };
  gapLedger: { edgeKey: string; emptyFace: string; disposition: string; ownerCountry: string; evidence: string; pocketHydroSrcIds: string[]; midpoint: number[] }[];
  derivation: { excludedCountries: { countryKey: string; reason: string }[] };
}

function toBorderInput() {
  return loadProvinces().filter((f) => f.geometry).map((f) => ({
    provinceId: f.properties.neId,
    name: f.properties.name,
    country: f.properties.admin ?? "",
    geometry: f.geometry,
  }));
}

const EXCLUDE = {
  Antarctica:
    "spec GEO#edge-cases row 6 (DEC-007, ASM-GEO-01): Antarctica is display-only land without province/country — not a country border feature",
};

describe("TC-0424 borders dataset locks (WBS-008027)", () => {
  // full-dataset re-derivation (the dissolve over 4,589 provinces) — the
  // explicit timeout keeps the lock runnable under coverage instrumentation
  it(
    "the committed dataset re-derives byte-identically from the committed provinces",
    () => {
      const res = dissolveProvincesByCountry(toBorderInput(), {
        excludedCountries: EXCLUDE,
        hydrography: loadHydrography().map((f) => ({ srcId: f.properties.srcId, class: f.properties.class, geometry: f.geometry })),
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const committed = loadBorders();
      const rederived = res.countries.map((c) => ({
        type: "Feature",
        properties: {
          countryKey: c.countryKey,
          name: c.name,
          provinceCount: c.provinceCount,
          source: committed[0]?.properties.source,
          confidence: "documented",
        },
        geometry: c.geometry,
      }));
      // geometry + identity must match feature-for-feature
      expect(rederived).toHaveLength(committed.length);
      for (let i = 0; i < committed.length; i++) {
        expect(rederived[i]!.properties.countryKey).toBe(committed[i]!.properties.countryKey);
        expect(rederived[i]!.properties.provinceCount).toBe(committed[i]!.properties.provinceCount);
        expect(JSON.stringify(rederived[i]!.geometry)).toBe(JSON.stringify(committed[i]!.geometry));
      }
    },
    180_000,
  );

  it("acceptance 1: 252 border features, 0 without a source record (manifest-verified)", () => {
    const borders = loadBorders();
    expect(borders).toHaveLength(252);
    const report = validateBorderDataset(borders.map((f) => ({ ...f.properties, geometry: f.geometry! })));
    expect(report.withoutSource).toBe(0);
    expect(report.pass).toBe(true);
    for (const f of borders) {
      expect(f.properties.source.dataset).toBe("ne_10m_admin_1_states_provinces");
      expect(f.properties.source.version).toBe("5.1.2");
      expect(f.properties.source.auditId).toBe("LA-2026-001");
      expect(f.properties.confidence).toBe("documented");
    }
  });

  it("acceptance 3 (GEO.017): every province-level inter-country border edge matches — 0 mismatches", () => {
    const input = toBorderInput();
    const expected = collectIntercountryBorderEdges(input);
    expect(expected).toHaveLength(68555);
    const report = validateSharedBorders(
      loadBorders().map((f) => ({ countryKey: f.properties.countryKey, geometry: f.geometry })),
      expected,
    );
    expect(report.missingCount).toBe(0);
    expect(report.extraCount).toBe(0);
    expect(report.selfPairCount).toBe(0);
    expect(report.multiUseCount).toBe(0);
    expect(report.mismatchCount).toBe(0);
    expect(report.sharedBorderEdgeCount).toBe(68555);
    expect(report.pass).toBe(true);
  });

  it("the gap ledger discharges all 71 flagged edges with evidence, 0 REQUIRES-RULE", () => {
    const report = loadReport("borders-validation") as BordersReport;
    expect(report.stats.gapEdgeCount).toBe(71);
    expect(report.stats.keptAsCoastlineCount).toBe(71);
    expect(report.stats.requiresRuleCount).toBe(0);
    const byFace: Record<string, number> = {};
    for (const row of report.gapLedger) byFace[row.emptyFace] = (byFace[row.emptyFace] ?? 0) + 1;
    expect(byFace).toEqual({
      "ocean-connected-water": 68,
      "enclosed-channel-sliver": 2,
      "enclosed-hydro-water": 1,
    });
    for (const row of report.gapLedger) {
      expect(row.disposition).toBe("kept-as-coastline");
      expect(row.evidence.length).toBeGreaterThan(20);
    }
    // the Caspian row cites committed hydrography evidence
    const caspian = report.gapLedger.find((r) => r.ownerCountry === "Azerbaijan");
    expect(caspian).toBeDefined();
    expect(caspian!.emptyFace).toBe("enclosed-hydro-water");
    expect(caspian!.pocketHydroSrcIds.length).toBeGreaterThan(0);
    // the two Uruguay-river rows are the evidence-less channel slivers
    const slivers = report.gapLedger.filter((r) => r.emptyFace === "enclosed-channel-sliver");
    expect(slivers.map((r) => r.ownerCountry).sort()).toEqual(["Brazil", "Uruguay"]);
  });

  it(
    "the topology re-run over the country dataset shows 0 overlaps and fully traced residual gaps",
    () => {
      const borders = loadBorders();
      const topology = validateTopology(borders.map((f) => ({ name: f.properties.countryKey, geometry: f.geometry })));
      expect(topology.counts["GEO-TOPO-RING-OPEN"]).toBe(0);
      expect(topology.counts["GEO-TOPO-RING-DEGENERATE"]).toBe(0);
      expect(topology.counts["GEO-TOPO-RING-SELF-INTERSECT"]).toBe(0);
      expect(topology.counts["GEO-TOPO-FEATURES-OVERLAP"]).toBe(0);
      const report = loadReport("borders-validation") as BordersReport;
      expect(report.countryTopologyRerun.allResidualTraced).toBe(true);
      expect(report.countryTopologyRerun.residualGapEdgeCount).toBe(topology.counts["GEO-TOPO-COVERAGE-GAP"]);
      expect(topology.counts["GEO-TOPO-COVERAGE-GAP"]).toBe(3);
    },
    180_000,
  );

  it("excludes Antarctica per the spec and keeps 252 administering entities", () => {
    const report = loadReport("borders-validation") as BordersReport;
    expect(report.derivation.excludedCountries).toEqual([
      { countryKey: "Antarctica", reason: expect.stringContaining("ASM-GEO-01") },
    ]);
    const borders = loadBorders();
    expect(borders.find((f) => f.properties.countryKey === "Antarctica")).toBeUndefined();
    expect(new Set(borders.map((f) => f.properties.countryKey)).size).toBe(252);
  });

  it("spot locks: Iran 31 provinces in area range; South Africa's Lesotho hole; Italy's two enclaves", () => {
    const borders = loadBorders();
    const iran = borders.find((f) => f.properties.countryKey === "Iran");
    expect(iran).toBeDefined();
    expect(iran!.properties.provinceCount).toBe(31);
    const iranArea = authalicPolygonAreaKm2(iran!.geometry as GeoJsonPolygonGeometry);
    expect(iranArea.ok).toBe(true);
    if (iranArea.ok) {
      expect(iranArea.value).toBeGreaterThan(1.4e6);
      expect(iranArea.value).toBeLessThan(1.9e6);
    }
    const sa = borders.find((f) => f.properties.countryKey === "South Africa")!;
    const les = borders.find((f) => f.properties.countryKey === "Lesotho")!;
    expect(sa).toBeDefined();
    expect(les).toBeDefined();
    const saParts = sa.geometry!.type === "Polygon" ? [sa.geometry!.coordinates] : sa.geometry!.coordinates;
    const holes = saParts.reduce((s, p) => s + p.length - 1, 0);
    expect(holes).toBeGreaterThanOrEqual(1);
    const italy = borders.find((f) => f.properties.countryKey === "Italy")!;
    const italyParts = italy.geometry!.type === "Polygon" ? [italy.geometry!.coordinates] : italy.geometry!.coordinates;
    const italyHoles = italyParts.reduce((s, p) => s + p.length - 1, 0);
    expect(italyHoles).toBe(2); // Vatican + San Marino
    expect(borders.find((f) => f.properties.countryKey === "Vatican")).toBeDefined();
    expect(borders.find((f) => f.properties.countryKey === "San Marino")).toBeDefined();
  });
});
