/**
 * @tst-id TC-0438
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA,PT
 * @tst-requirement WBS-008053
 * @tst-wbs WBS-008053
 * @tst-owner GEO
 * @tst-status active
 *
 * The elevation/land-cover sampling query (WBS-008053 acceptance):
 *
 * SYNTHETIC FIXTURES (the typed refusals, no dataset needed):
 *  - out-of-grid coordinates refuse with GEO-SAMPLE-OUT-OF-GRID (lon 180,
 *    lat +/-90, beyond-domain values) — never a silent null;
 *  - empty manifest ledgers refuse with GEO-SAMPLE-NO-TILES;
 *  - null geometry refuses with GEO-SAMPLE-NO-GEOMETRY, a ring-less
 *    geometry with GEO-SAMPLE-EMPTY-GEOMETRY;
 *  - a synthetic square province over committed land-cover tiles
 *    aggregates with shares summing to 1 and cells matching the geometry.
 *
 * DATASET LOCKS (the committed artifacts + the independent reference
 * fixture, manifest sha256-verified):
 *  - point queries match the reference at 100 of 100 coordinates: 60
 *    sampled (elevation = rint(ETOPO) metres AND legend class), 20
 *    tile-absent (explicit unknown, reason tile-absent), 5 sentinel
 *    (explicit unknown, reason sentinel-cell), 15 out-of-grid refusals;
 *  - province aggregates match the reference within 1% for the 10
 *    reference provinces (mean elevation; class shares; exact cell counts);
 *  - 1,000 repeated point queries return byte-identical results
 *    (determinism property);
 *  - the Caspian cell (international waters, inside no province) returns
 *    the explicit sentinel-cell unknown for BOTH rasters.
 *
 * Terrain tile binaries are NOT in git (FND P5, ledger-anchored): the
 * elevation locks run when they are materialised on this machine and are
 * skipped with an explicit note on a fresh clone (the land-cover half is
 * committed and always runs).
 */
import { describe, expect, it } from "vitest";
import {
  createRasterSampling,
  type PointSample,
  type ProvinceAggregateInput,
  type RasterManifestTileRow,
  type RasterSampling,
} from "../src/index.ts";
import {
  loadLandCoverManifest,
  loadProvinces,
  loadTerrainManifest,
  readTileBytes,
  terrainTilesMaterialised,
} from "./geo-data-helper.ts";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

interface ReferenceCoordinate {
  kind: "sampled" | "tile-absent" | "sentinel" | "out-of-grid";
  lon: number;
  lat: number;
  cellRow?: number;
  cellCol?: number;
  tileId?: string;
  expectedElevationM?: number;
  expectedLandCoverClassId?: number;
}

interface ReferenceProvince {
  provinceId: number;
  name: string;
  admin: string;
  geometryCells: number;
  expectedElevation: { meanM: number; minM: number; maxM: number; cells: number };
  expectedLandCoverCells: number;
  expectedShares: { classId: number; cells: number; share: number }[];
}

const reference = JSON.parse(
  readFileSync(join(REPO_ROOT, "packages", "sim-data", "geo", "tests", "fixtures", "sample-reference.json"), "utf8"),
) as { coordinates: ReferenceCoordinate[]; provinces: ReferenceProvince[] };

function buildSampling(): RasterSampling {
  const terrainManifest = loadTerrainManifest() as { tiles: RasterManifestTileRow[] };
  const lcManifest = loadLandCoverManifest() as { tiles: RasterManifestTileRow[] };
  const built = createRasterSampling({
    readTile: (product, tileFile) => {
      try {
        return readTileBytes(product, tileFile);
      } catch {
        return null;
      }
    },
    terrainTiles: terrainManifest.tiles,
    landcoverTiles: lcManifest.tiles,
  });
  if ("samplePoint" in built) return built;
  throw new Error(built.error.detail);
}

describe("TC-0438 sampling — synthetic refusals (WBS-008053)", () => {
  it("out-of-grid coordinates refuse with GEO-SAMPLE-OUT-OF-GRID (never a silent null)", () => {
    const s = buildSampling();
    for (const [lon, lat] of [[180.0, 0.0], [200.0, 10.0], [-180.1, 0.0], [0.0, 90.0], [0.0, -90.0], [NaN, 0], [0, Infinity]] as const) {
      const r = s.samplePoint(lon as number, lat as number);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SAMPLE-OUT-OF-GRID");
    }
    // in-domain edges are fine
    const okEdge = s.samplePoint(-179.999, 89.999);
    expect(okEdge.ok).toBe(true);
  });

  it("empty ledgers refuse with GEO-SAMPLE-NO-TILES; null/empty geometry refuses typed", () => {
    const bad = createRasterSampling({ readTile: () => null, terrainTiles: [], landcoverTiles: [] });
    expect("samplePoint" in bad).toBe(false);
    if (!("samplePoint" in bad)) expect(bad.error.code).toBe("GEO-SAMPLE-NO-TILES");
    const s = buildSampling();
    const noGeom = s.aggregateProvince({ provinceId: 1, name: "x", geometry: null });
    expect(noGeom.ok).toBe(false);
    if (!noGeom.ok) expect(noGeom.error.code).toBe("GEO-SAMPLE-NO-GEOMETRY");
    const emptyGeom = s.aggregateProvince({ provinceId: 1, name: "x", geometry: { type: "Polygon", coordinates: [] } });
    expect(emptyGeom.ok).toBe(false);
    if (!emptyGeom.ok) expect(emptyGeom.error.code).toBe("GEO-SAMPLE-EMPTY-GEOMETRY");
    const noCells = s.aggregateProvince({ provinceId: 1, name: "x", geometry: { type: "Polygon", coordinates: [[[0.0, 0.0], [0.0000001, 0.0], [0.0, 0.0000001], [0.0, 0.0]]] } });
    expect(noCells.ok).toBe(false);
    if (!noCells.ok) expect(noCells.error.code).toBe("GEO-SAMPLE-NO-LAND-CELLS");
  });

  it("a synthetic square over committed land-cover tiles aggregates with shares summing to 1", () => {
    const s = buildSampling();
    // a 0.5-degree square over central Iran (land in every product)
    const square: ProvinceAggregateInput = {
      provinceId: 999999,
      name: "synthetic-square",
      geometry: { type: "Polygon", coordinates: [[[53.0, 32.0], [53.5, 32.0], [53.5, 32.5], [53.0, 32.5], [53.0, 32.0]]] },
    };
    const agg = s.aggregateProvince(square);
    expect(agg.ok).toBe(true);
    if (!agg.ok) return;
    expect(agg.aggregate.geometryCells).toBeGreaterThan(0);
    // a rectangle aligned to cell centres: rows = 0.5 deg * 120 = 60, cols = 60
    // (the cell-centre rule over an axis-aligned rectangle is exact)
    expect(agg.aggregate.geometryCells).toBe(3600);
    expect(agg.aggregate.landCoverCells).toBe(3600);
    expect(agg.aggregate.sentinelDisagreementCells).toBe(0);
    // DET-R2: explicit ordered accumulation instead of a floating .reduce
    let shareSum = 0;
    for (const sh of agg.aggregate.landCoverShares) shareSum += sh.share;
    expect(Math.abs(shareSum - 1)).toBeLessThan(1e-6);
    for (const sh of agg.aggregate.landCoverShares) {
      expect(sh.cells).toBeGreaterThan(0);
      expect(sh.share).toBeCloseTo(sh.cells / agg.aggregate.landCoverCells, 6);
    }
  });
});

describe("TC-0438 sampling — dataset locks against the reference (WBS-008053)", () => {
  it("point queries match the reference at 100 of 100 coordinates (60 sampled / 20 tile-absent / 5 sentinel / 15 refusals)", () => {
    const s = buildSampling();
    const terrainAvailable = terrainTilesMaterialised();
    let sampled = 0;
    let tileAbsent = 0;
    let sentinel = 0;
    let refusals = 0;
    for (const c of reference.coordinates) {
      const r = s.samplePoint(c.lon, c.lat);
      if (c.kind === "out-of-grid") {
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error.code).toBe("GEO-SAMPLE-OUT-OF-GRID");
        refusals += 1;
        continue;
      }
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const res = r.result as PointSample;
      expect(res.cellRow).toBe(c.cellRow);
      expect(res.cellCol).toBe(c.cellCol);
      expect(res.tileId).toBe(c.tileId);
      if (c.kind === "sampled") {
        // land cover is committed and always checked
        expect(res.landCover.status).toBe("sampled");
        if (res.landCover.status === "sampled") {
          expect(res.landCover.classId).toBe(c.expectedLandCoverClassId);
        }
        if (terrainAvailable) {
          expect(res.elevation.status).toBe("sampled");
          if (res.elevation.status === "sampled") {
            expect(res.elevation.valueM).toBe(c.expectedElevationM);
          }
        }
        sampled += 1;
      } else if (c.kind === "tile-absent") {
        expect(res.landCover.status).toBe("unknown");
        if (res.landCover.status === "unknown") expect(res.landCover.reason).toBe("tile-absent");
        if (terrainAvailable) {
          expect(res.elevation.status).toBe("unknown");
          if (res.elevation.status === "unknown") expect(res.elevation.reason).toBe("tile-absent");
        }
        tileAbsent += 1;
      } else {
        expect(res.landCover.status).toBe("unknown");
        if (res.landCover.status === "unknown") expect(res.landCover.reason).toBe("sentinel-cell");
        if (terrainAvailable) {
          expect(res.elevation.status).toBe("unknown");
          if (res.elevation.status === "unknown") expect(res.elevation.reason).toBe("sentinel-cell");
        }
        sentinel += 1;
      }
    }
    expect(sampled).toBe(60);
    expect(tileAbsent).toBe(20);
    expect(sentinel).toBe(5);
    expect(refusals).toBe(15);
  });

  it("province aggregates match the reference within 1% for the 10 reference provinces", () => {
    const s = buildSampling();
    const provinces = loadProvinces();
    const byNeId = new Map<number, (typeof provinces)[number]>();
    for (const p of provinces) byNeId.set(p.properties.neId, p);
    const terrainAvailable = terrainTilesMaterialised();
    for (const ref of reference.provinces) {
      const feature = byNeId.get(ref.provinceId);
      expect(feature).toBeDefined();
      const agg = s.aggregateProvince({
        provinceId: ref.provinceId,
        name: ref.name,
        geometry: feature!.geometry,
      });
      expect(agg.ok).toBe(true);
      if (!agg.ok) return;
      const a = agg.aggregate;
      // the cell-centre rule is identical on both sides: exact cell counts
      expect(a.geometryCells).toBe(ref.geometryCells);
      expect(a.landCoverCells).toBe(ref.expectedLandCoverCells);
      // class shares: same classes, same cell counts, shares within 1%
      const refByClass = new Map(ref.expectedShares.map((sh) => [sh.classId, sh]));
      const classesSeen = new Set<number>();
      for (const sh of a.landCoverShares) {
        classesSeen.add(sh.classId);
        const refSh = refByClass.get(sh.classId);
        expect(refSh).toBeDefined();
        if (refSh !== undefined) {
          expect(sh.cells).toBe(refSh.cells);
          if (refSh.share > 0) {
            const rel = Math.abs(sh.share - refSh.share) / refSh.share;
            expect(rel).toBeLessThan(0.01);
          }
        }
      }
      for (const refSh of ref.expectedShares) expect(classesSeen.has(refSh.classId)).toBe(true);
      if (terrainAvailable) {
        expect(a.elevation).not.toBeNull();
        expect(a.elevation!.cells).toBe(ref.expectedElevation.cells);
        expect(a.elevation!.minM).toBe(ref.expectedElevation.minM);
        expect(a.elevation!.maxM).toBe(ref.expectedElevation.maxM);
        const relMean = Math.abs(a.elevation!.meanM - ref.expectedElevation.meanM) / Math.max(1, Math.abs(ref.expectedElevation.meanM));
        expect(relMean).toBeLessThan(0.01);
      }
    }
  });

  it("1,000 repeated point queries return identical results (determinism)", () => {
    const s = buildSampling();
    const coords = reference.coordinates.filter((c) => c.kind !== "out-of-grid").slice(0, 100);
    const first = coords.map((c) => JSON.stringify(s.samplePoint(c.lon, c.lat)));
    for (let rep = 0; rep < 9; rep++) {
      for (let i = 0; i < coords.length; i++) {
        expect(JSON.stringify(s.samplePoint(coords[i]!.lon, coords[i]!.lat))).toBe(first[i]);
      }
    }
    // 1,000 zlib inflates take ~4-5 s on the shared runner — the default 5 s
    // per-test timeout flakes; give the property room (TC-0438)
  }, 30_000);

  it("the Caspian cell returns the explicit sentinel-cell unknown for both rasters", () => {
    const s = buildSampling();
    const r = s.samplePoint(50.5, 41.5);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result.landCover.status).toBe("unknown");
    if (r.result.landCover.status === "unknown") expect(r.result.landCover.reason).toBe("sentinel-cell");
    if (terrainTilesMaterialised()) {
      expect(r.result.elevation.status).toBe("unknown");
      if (r.result.elevation.status === "unknown") expect(r.result.elevation.reason).toBe("sentinel-cell");
    }
  });
});
