/**
 * @tst-id TC-0436
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008024
 * @tst-wbs WBS-008024 WBS-008025
 * @tst-owner GEO
 * @tst-status active
 *
 * The terrain/land-cover raster record contract (WBS-008024/WBS-008025
 * acceptance re-lock):
 *
 * SYNTHETIC FIXTURES (the codec + the audits):
 *  - elevation and land-cover tiles round-trip through the versioned
 *    20-byte header + zlib-6 body (deflate level 6, the SAV codec);
 *  - every typed rejection fires: bad magic, truncated header, corrupt
 *    body, zero dims, out-of-grid coordinates, wrong cell size, wrong
 *    no-data sentinel, unlisted class value (with the pixel index);
 *  - the frozen legend invariants: 18 classes, unique ids 1..18, tokens
 *    from the eight ART tint families, source classes disjoint and
 *    covering the 37-value CCI universe EXACTLY;
 *  - validateLandCoverLegendFile rejects the seeded mutations (duplicate
 *    id, below-minimum class count, unknown token, unmapped universe
 *    value, no-data mismatch, version mismatch);
 *  - validateRasterManifest rejects the seeded mutations (wrong type,
 *    grid mismatch, duplicate tile ids, out-of-grid tile, tile without
 *    source/resolution, bad sha256, bad file name, inconsistent totals,
 *    budget breach, unlisted census key).
 *
 * DATASET LOCKS (the committed artifacts, manifest sha256-verified):
 *  - legend.json: the validator passes, 18 classes, spot mappings
 *    (210->water, 220->snow-ice);
 *  - both manifests: the validators pass, tile counts re-add, the size
 *    budget holds, land cells in the sane global range;
 *  - land-cover tile FILES are committed: three ledger tiles (first,
 *    middle, last) inflate, match their manifest sha256, carry only
 *    listed classes and re-count their land cells;
 *  - elevation tile files are UNTRACKED by policy (~230 MB, the
 *    manifest-ledger anchor): the byte-level locks run only where the
 *    build was materialised (skip-with-reason elsewhere).
 */
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CCI_LCCS_CLASS_UNIVERSE,
  ELEVATION_NO_DATA,
  LANDCOVER_COLOUR_TOKENS,
  LANDCOVER_LEGEND,
  LANDCOVER_LEGEND_VERSION,
  LANDCOVER_NO_DATA,
  RASTER_TILE_GRID,
  RASTER_TILE_HEADER_BYTES,
  decodeRasterTileHeader,
  inflateElevationTile,
  inflateLandCoverTile,
  validateLandCoverLegendFile,
  validateRasterManifest,
} from "../src/index.ts";
import {
  loadLandCoverLegend,
  loadLandCoverManifest,
  loadTerrainManifest,
  readTileBytes,
  terrainTilesMaterialised,
} from "./geo-data-helper.ts";

// ---- synthetic tile builders (the Python build's twin) ---------------------

function elevTile(row: number, col: number, values: number[], nodata: number = ELEVATION_NO_DATA): Uint8Array {
  const body = Buffer.alloc(values.length * 2);
  for (let i = 0; i < values.length; i++) body.writeInt16LE(values[i]!, i * 2);
  return tileContainer("GEL1", row, col, 1, values.length, nodata, deflateSync(body, { level: 6 }));
}
function lcTile(row: number, col: number, values: number[], nodata: number = LANDCOVER_NO_DATA): Uint8Array {
  return tileContainer("GCL1", row, col, 1, values.length, nodata, deflateSync(Buffer.from(values), { level: 6 }));
}
function lcTile2d(row: number, col: number, h: number, w: number, values: number[]): Uint8Array {
  return tileContainer("GCL1", row, col, h, w, LANDCOVER_NO_DATA, deflateSync(Buffer.from(values), { level: 6 }));
}
function tileContainer(magic: string, row: number, col: number, h: number, w: number, nodata: number, body: Buffer): Uint8Array {
  const head = Buffer.alloc(RASTER_TILE_HEADER_BYTES);
  head.write(magic, 0, "latin1");
  head.writeUInt16LE(row, 4);
  head.writeUInt16LE(col, 6);
  head.writeUInt16LE(h, 8);
  head.writeUInt16LE(w, 10);
  head.writeUInt32LE(RASTER_TILE_GRID.cellSizeArcSec * 1000, 12);
  head.writeInt32LE(nodata, 16);
  return new Uint8Array(Buffer.concat([head, body]));
}

describe("TC-0436 raster records — synthetic fixtures (WBS-008024/008025)", () => {
  it("elevation tiles round-trip the versioned container", () => {
    const buf = elevTile(13, 50, [0, -429, 1157, 8354, -32768, 32767]);
    const res = inflateElevationTile(buf);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.tile.header.kind).toBe("elevation");
    expect(res.tile.header.version).toBe(1);
    expect(res.tile.header.tileRow).toBe(13);
    expect(res.tile.header.tileCol).toBe(50);
    expect(Array.from(res.tile.values)).toEqual([0, -429, 1157, 8354, -32768, 32767]);
  });

  it("land-cover tiles round-trip and accept exactly the sentinel + legend ids", () => {
    const buf = lcTile(0, 0, [0, 1, 18, 9, 17]);
    const res = inflateLandCoverTile(buf);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(Array.from(res.tile.values)).toEqual([0, 1, 18, 9, 17]);
  });

  it("rejects a bad magic with GEO-RAS-MAGIC", () => {
    const res = decodeRasterTileHeader(tileContainer("GXX1", 0, 0, 1, 1, ELEVATION_NO_DATA, Buffer.alloc(2)));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("GEO-RAS-MAGIC");
  });

  it("rejects a truncated header with GEO-RAS-TRUNCATED", () => {
    const res = decodeRasterTileHeader(new Uint8Array(10));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("GEO-RAS-TRUNCATED");
  });

  it("rejects a corrupt zlib body with GEO-RAS-BODY-INVALID", () => {
    const good = elevTile(1, 1, [5, 6]);
    const bad = good.slice();
    bad[RASTER_TILE_HEADER_BYTES]! ^= 0xff; // flip a body byte
    const res = inflateElevationTile(bad);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("GEO-RAS-BODY-INVALID");
    expect(res.detail).toContain("r1c1");
  });

  it("rejects zero dims with GEO-RAS-DIMS", () => {
    const res = decodeRasterTileHeader(tileContainer("GEL1", 0, 0, 0, 5, ELEVATION_NO_DATA, Buffer.alloc(0)));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("GEO-RAS-DIMS");
  });

  it("rejects out-of-grid tile coordinates with GEO-RAS-GRID", () => {
    const res = decodeRasterTileHeader(tileContainer("GEL1", 36, 0, 1, 1, ELEVATION_NO_DATA, Buffer.alloc(2)));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("GEO-RAS-GRID");
  });

  it("rejects a wrong cell size with GEO-RAS-CELLSIZE", () => {
    const head = Buffer.alloc(RASTER_TILE_HEADER_BYTES);
    head.write("GEL1", 0, "latin1");
    head.writeUInt16LE(0, 4); head.writeUInt16LE(0, 6);
    head.writeUInt16LE(1, 8); head.writeUInt16LE(1, 10);
    head.writeUInt32LE(60000, 12); // 60" — not the grid constant
    head.writeInt32LE(ELEVATION_NO_DATA, 16);
    const res = decodeRasterTileHeader(new Uint8Array(head));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("GEO-RAS-CELLSIZE");
  });

  it("rejects a wrong no-data sentinel with GEO-RAS-NODATA", () => {
    const res = decodeRasterTileHeader(elevTile(0, 0, [1], -9999));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("GEO-RAS-NODATA");
  });

  it("rejects an unlisted land-cover class value with the pixel coordinates", () => {
    // 2x3 tile; 19 sits at pixel index 5 => row 1, col 2
    const res = inflateLandCoverTile(lcTile2d(2, 3, 2, 3, [1, 2, 3, 1, 2, 19]));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("GEO-RAS-CLASS-UNLISTED");
    expect(res.detail).toContain("r2c3");
    expect(res.detail).toContain("pixel 5");
    expect(res.detail).toContain("row 1");
    expect(res.detail).toContain("col 2");
  });

  it("the frozen legend covers the 37-value CCI universe exactly and disjointly", () => {
    expect(LANDCOVER_LEGEND.length).toBe(18);
    expect(new Set(LANDCOVER_LEGEND.map((c) => c.id))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]));
    const seen = new Set<number>();
    for (const c of LANDCOVER_LEGEND) {
      expect(LANDCOVER_COLOUR_TOKENS).toContain(c.colourToken);
      for (const s of c.sourceClasses) {
        expect(seen.has(s)).toBe(false);
        seen.add(s);
      }
    }
    // coverage over the canonical universe array (no Set iteration/spread —
    // LINT-DET-ORDER); disjointness is proven by the no-duplicate assertions
    expect(seen.size).toBe(CCI_LCCS_CLASS_UNIVERSE.length);
    for (let i = 0; i < CCI_LCCS_CLASS_UNIVERSE.length; i++) {
      expect(seen.has(CCI_LCCS_CLASS_UNIVERSE[i]!)).toBe(true);
    }
    expect(LANDCOVER_LEGEND_VERSION).toBe(1);
    expect(LANDCOVER_NO_DATA).toBe(0);
  });

  it("validateLandCoverLegendFile passes the canonical doc and rejects seeded mutations", () => {
    const canonical = {
      version: LANDCOVER_LEGEND_VERSION,
      noDataValue: LANDCOVER_NO_DATA,
      classes: LANDCOVER_LEGEND.map((c) => ({ ...c, sourceClasses: [...c.sourceClasses] })),
    };
    expect(validateLandCoverLegendFile(canonical).pass).toBe(true);
    // duplicate id
    const dup = structuredClone(canonical);
    dup.classes[1]!.id = dup.classes[0]!.id;
    expect(validateLandCoverLegendFile(dup).duplicateIds).toBe(1);
    expect(validateLandCoverLegendFile(dup).pass).toBe(false);
    // below the 8-class floor
    const few = structuredClone(canonical);
    few.classes = few.classes.slice(0, 7);
    expect(validateLandCoverLegendFile(few).classesBelowMinimum).toBe(true);
    expect(validateLandCoverLegendFile(few).pass).toBe(false);
    // unknown colour token
    const token = structuredClone(canonical);
    token.classes[0]!.colourToken = "art.tint.landcover.magenta";
    expect(validateLandCoverLegendFile(token).unknownTokens).toBe(1);
    expect(validateLandCoverLegendFile(token).pass).toBe(false);
    // a source value outside the documented universe
    const alien = structuredClone(canonical);
    alien.classes[0]!.sourceClasses = [999];
    expect(validateLandCoverLegendFile(alien).sourceClassesOutsideUniverse).toBe(1);
    expect(validateLandCoverLegendFile(alien).pass).toBe(false);
    // an unmapped universe value breaks exact coverage
    const hole = structuredClone(canonical);
    hole.classes[17]!.sourceClasses = [219]; // 220 no longer mapped
    expect(validateLandCoverLegendFile(hole).universeCoverageComplete).toBe(false);
    expect(validateLandCoverLegendFile(hole).pass).toBe(false);
    // no-data / version mismatches
    const nd = structuredClone(canonical);
    nd.noDataValue = 255;
    expect(validateLandCoverLegendFile(nd).noDataMatches).toBe(false);
    const ver = structuredClone(canonical);
    ver.version = 2;
    expect(validateLandCoverLegendFile(ver).versionMatches).toBe(false);
  });
});

// ---- synthetic manifests -----------------------------------------------------

function tileRow(over: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "r00c00",
    file: "tiles/r00c00.bin",
    row: 0,
    col: 0,
    cells: 360000,
    landCells: 1000,
    bytes: 2000,
    sha256: "a".repeat(64),
    resolutionM: { x: 927, y: 927 },
    source: { auditId: "LA-2026-006", dataset: "ETOPO_2022_v1_30s_N90W180_surface" },
    ...over,
  };
}
function terrManifest(tiles: Record<string, unknown>[], totalsOver: Record<string, unknown> = {}): Record<string, unknown> {
  const storedBytes = tiles.reduce((s, t) => s + (t.bytes as number), 0);
  const landCells = tiles.reduce((s, t) => s + (t.landCells as number), 0);
  return {
    type: "farmandeh/geo-terrain-manifest@1",
    // a fresh grid object per fixture — mutating a shared one would leak into
    // the other suites of this file (the frozen module constant is never
    // placed directly into a fixture)
    grid: {
      tileRows: RASTER_TILE_GRID.tileRows,
      tileCols: RASTER_TILE_GRID.tileCols,
      tileHeightCells: RASTER_TILE_GRID.tileHeightCells,
      tileWidthCells: RASTER_TILE_GRID.tileWidthCells,
      cellSizeArcSec: RASTER_TILE_GRID.cellSizeArcSec,
    },
    totals: {
      tileCount: tiles.length, landCells, storedBytes,
      storedMB: storedBytes / 1e6, sizeBudgetMB: 1500, budgetPass: true,
      ...totalsOver,
    },
    tiles,
  };
}

describe("TC-0436 raster manifests — synthetic fixtures", () => {
  it("accepts a well-formed elevation manifest", () => {
    const m = terrManifest([tileRow({}), tileRow({ id: "r00c01", file: "tiles/r00c01.bin", col: 1 })]);
    const audit = validateRasterManifest(m, "elevation");
    expect(audit.pass).toBe(true);
    expect(audit.tileCount).toBe(2);
  });

  it("rejects the seeded manifest mutations", () => {
    const wrongType = terrManifest([tileRow({})]);
    wrongType.type = "farmandeh/geo-terrain-manifest@2";
    expect(validateRasterManifest(wrongType, "elevation").typeMatches).toBe(false);
    const wrongGrid = terrManifest([tileRow({})]);
    (wrongGrid.grid as Record<string, number>).tileRows = 40;
    expect(validateRasterManifest(wrongGrid, "elevation").gridMatches).toBe(false);
    const dup = terrManifest([tileRow({}), tileRow({ id: "r00c00" })]);
    expect(validateRasterManifest(dup, "elevation").duplicateTileIds).toBe(1);
    const offGrid = terrManifest([tileRow({ row: 99 })]);
    expect(validateRasterManifest(offGrid, "elevation").tilesOutsideGrid).toBe(1);
    const noSource = terrManifest([tileRow({ source: null })]);
    expect(validateRasterManifest(noSource, "elevation").tilesWithoutSource).toBe(1);
    const noRes = terrManifest([tileRow({ resolutionM: { x: 0, y: 10 } })]);
    expect(validateRasterManifest(noRes, "elevation").tilesWithoutResolution).toBe(1);
    const badHash = terrManifest([tileRow({ sha256: "xyz" })]);
    expect(validateRasterManifest(badHash, "elevation").badSha256).toBe(1);
    const badFile = terrManifest([tileRow({ file: "elsewhere.bin" })]);
    expect(validateRasterManifest(badFile, "elevation").badFileNames).toBe(1);
    const totals = terrManifest([tileRow({})], { tileCount: 7 });
    expect(validateRasterManifest(totals, "elevation").totalsConsistent).toBe(false);
    const breach = terrManifest([tileRow({ bytes: 1 })], { storedMB: 2000, budgetPass: false });
    expect(validateRasterManifest(breach, "elevation").sizeBudgetPass).toBe(false);
    expect(validateRasterManifest(breach, "elevation").pass).toBe(false);
  });

  it("rejects an unlisted census key on land-cover manifests", () => {
    const m = terrManifest([tileRow({})]);
    m.type = "farmandeh/geo-landcover-manifest@1";
    (m as Record<string, unknown>).classCensus = { "1": 5, "19": 2 };
    const audit = validateRasterManifest(m, "land-cover");
    expect(audit.classCensusComplete).toBe(false);
    expect(audit.pass).toBe(false);
  });
});

// ---- dataset locks ------------------------------------------------------------

describe("TC-0436 dataset locks — the committed raster artifacts", () => {
  it("legend.json validates with 18 classes and the spot source mappings", () => {
    const legend = loadLandCoverLegend() as { classes: { id: number; sourceClasses: number[] }[] };
    const audit = validateLandCoverLegendFile(legend);
    expect(audit.pass).toBe(true);
    expect(audit.classCount).toBe(18);
    const water = (legend.classes as { id: number; sourceClasses: number[] }[]).find((c) => c.sourceClasses.includes(210));
    expect(water?.id).toBe(18);
    const ice = (legend.classes as { id: number; sourceClasses: number[] }[]).find((c) => c.sourceClasses.includes(220));
    expect(ice?.id).toBe(17);
  });

  it("terrain/manifest.json validates: every tile sourced, budget holds, land cells in the sane range", () => {
    const manifest = loadTerrainManifest() as {
      totals: { tileCount: number; landCells: number; storedMB: number; storedBytes: number };
      tiles: { bytes: number; landCells: number }[];
    };
    const audit = validateRasterManifest(manifest, "elevation");
    expect(audit.pass).toBe(true);
    expect(audit.tileCount).toBeGreaterThan(900);
    // land extent includes Antarctica (the 1-province feature) and inland
    // lakes inside province polygons: 149M km2 land + 14M Antarctica +
    // inland waters over the ~0.55 km2 mean 30" cell => ~308M cells
    expect(audit.landCells).toBeGreaterThan(250_000_000);
    expect(audit.landCells).toBeLessThan(350_000_000);
    expect(audit.storedMB).toBeLessThanOrEqual(1500);
    // JS-side re-add of the stored size (independent of the Python writer;
    // explicit integer loop — LINT-DET-ORDER forbids floating .reduce)
    let reAdded = 0;
    for (const t of manifest.tiles) reAdded += t.bytes;
    expect(reAdded).toBe(manifest.totals.storedBytes);
  });

  it("landcover/manifest.json validates with a fully-listed census", () => {
    const manifest = loadLandCoverManifest() as { totals: { tileCount: number }; classCensus: Record<string, number> };
    const audit = validateRasterManifest(manifest, "land-cover");
    expect(audit.pass).toBe(true);
    expect(audit.tileCount).toBe(manifest.totals.tileCount);
    const listed = new Set<number>([0, ...LANDCOVER_LEGEND.map((c) => c.id)]);
    for (const key of Object.keys(manifest.classCensus)) {
      expect(listed.has(Number(key))).toBe(true);
    }
  });

  it("committed land-cover tile files: ledger tiles inflate, match their sha256 and re-count their land cells", () => {
    const manifest = loadLandCoverManifest() as {
      tiles: { id: string; file: string; bytes: number; sha256: string; landCells: number; row: number; col: number }[];
    };
    const picks = [0, Math.floor(manifest.tiles.length / 2), manifest.tiles.length - 1];
    for (const idx of picks) {
      const t = manifest.tiles[idx];
      if (!t) throw new Error(`ledger index ${idx} missing`);
      const bytes = readTileBytes("landcover", t.file);
      expect(bytes.length).toBe(t.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(t.sha256);
      const res = inflateLandCoverTile(bytes);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.tile.header.tileRow).toBe(t.row);
      expect(res.tile.header.tileCol).toBe(t.col);
      let land = 0;
      for (const v of res.tile.values) if (v !== LANDCOVER_NO_DATA) land += 1;
      expect(land).toBe(t.landCells);
    }
  });

  it.skipIf(!terrainTilesMaterialised())(
    "elevation tile files (untracked by policy): ledger tiles inflate and match their manifest pins where materialised",
    () => {
      const manifest = loadTerrainManifest() as {
        tiles: { id: string; file: string; bytes: number; sha256: string; landCells: number; row: number; col: number }[];
      };
      const picks = [0, manifest.tiles.length - 1];
      for (const idx of picks) {
        const t = manifest.tiles[idx];
        if (!t) throw new Error(`ledger index ${idx} missing`);
        const bytes = readTileBytes("terrain", t.file);
        expect(bytes.length).toBe(t.bytes);
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(t.sha256);
        const res = inflateElevationTile(bytes);
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        let land = 0;
        for (const v of res.tile.values) if (v !== ELEVATION_NO_DATA) land += 1;
        expect(land).toBe(t.landCells);
      }
    },
  );
});
