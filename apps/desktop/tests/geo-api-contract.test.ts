/**
 * @tst-id TC-0452
 * @tst-layer integration
 * @tst-class C-INT
 * @tst-evidence IT,UT,DA
 * @tst-requirement WBS-008065
 * @tst-wbs WBS-008065, WBS-008031, WBS-008032, WBS-008033, WBS-008050, WBS-008051, WBS-008052, WBS-008053, WBS-008035
 * @tst-owner GEO
 * @tst-status active
 *
 * The GEO query + map-event API contract suite (WBS-008065 acceptance):
 * EXACTLY 30 numbered cases — 5 per acceptance entry — over the PUBLISHED
 * api (#api spec anchor, docs/spec/GEO.md): province by ID, containing
 * province, neighbours, hop distance, sampling and the selection event.
 *
 * The suite lives at the composition edge (apps/desktop/tests) where the
 * @farmandeh/geo queries and the @farmandeh/render-map event hub
 * legitimately meet (the ADR-0002 matrix forbids the packages from
 * importing each other; the desktop app may import both).
 *
 *  - case 1 of every entry locks the PUBLICATION itself: the entry sits
 *    in the frozen GEO_QUERY_API_ENTRIES list, typed: true, with its
 *    home module, and the whole list passes checkQueryApiEntries (>= 6
 *    entries, 0 untyped — the acceptance's list rule);
 *  - cases 2-5 lock the BEHAVIOURAL contract of the entry over hermetic
 *    seeded fixtures (synthetic provinces/graphs) and the committed
 *    raster manifests (land-cover tiles are git-committed; terrain
 *    tiles may be absent — then the explicit-unknown contract applies).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  GEO_QUERY_API_ENTRIES,
  GEO_QUERY_API_VERSION,
  checkQueryApiEntries,
  provinceById,
  type QueryApiEntry,
} from "@farmandeh/geo/src/api.ts";
import type { ProvinceRecord } from "@farmandeh/geo/src/loader-errors.ts";
import { buildSpatialIndex } from "@farmandeh/geo/src/spatial-index.ts";
import { buildGraphQueryIndex } from "@farmandeh/geo/src/graph-query.ts";
import type { AdjacencyGraph } from "@farmandeh/geo/src/adjacency.ts";
import { createRasterSampling } from "@farmandeh/geo/src/sample.ts";
import type { RasterManifestTileRow } from "@farmandeh/geo/src/raster-records.ts";
import { createMapEventHub } from "@farmandeh/render-map/src/events.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const GEO_DATA = join(REPO_ROOT, "data", "geo");

/** The published entry named `name` (throws when absent — the case 1s). */
function entry(name: string): QueryApiEntry {
  const found = GEO_QUERY_API_ENTRIES.find((e) => e.name === name);
  if (found === undefined) throw new Error(`entry ${name} missing from GEO_QUERY_API_ENTRIES`);
  return found;
}

// ---------------------------------------------------------------------------
// hermetic fixtures
// ---------------------------------------------------------------------------

const RECORDS: readonly ProvinceRecord[] = [
  {
    neId: 1159307725,
    name: "Alpha",
    admin: "Testland",
    geometry: { type: "Polygon", coordinates: [[[0, 0], [0, 2], [2, 2], [2, 0], [0, 0]]] },
  },
  {
    neId: 1159307726,
    name: "Beta",
    admin: "Testland",
    geometry: { type: "Polygon", coordinates: [[[2, 0], [2, 2], [4, 2], [4, 0], [2, 0]]] },
  },
  {
    neId: 1159307727,
    name: "Gamma",
    admin: "Otherland",
    geometry: { type: "Polygon", coordinates: [[[10, 10], [10, 12], [12, 12], [12, 10], [10, 10]]] },
  },
];

/** Province A (big square) with a hole; province B fills the hole (the enclave). */
const HOLE_FEATURES = [
  {
    provinceId: 1,
    geometry: {
      type: "Polygon" as const,
      coordinates: [
        [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]], // outer
        [[4, 4], [4, 6], [6, 6], [6, 4], [4, 4]], // the hole
      ],
    },
  },
  {
    provinceId: 2,
    geometry: {
      type: "Polygon" as const,
      coordinates: [[[4, 4], [4, 6], [6, 6], [6, 4], [4, 4]]],
    },
  },
];

/** The chain graph 100 - 101 - 102 - 103 plus the island 200 (asymmetric input order on purpose). */
function chainGraph(): AdjacencyGraph {
  return {
    nodes: [
      { provinceId: 103, neighbours: [102] },
      { provinceId: 100, neighbours: [101] },
      { provinceId: 101, neighbours: [102, 100] },
      { provinceId: 102, neighbours: [101, 103] },
      { provinceId: 200, neighbours: [] },
    ],
  };
}

function samplingService() {
  const terrain = JSON.parse(readFileSync(join(GEO_DATA, "terrain", "manifest.json"), "utf8")) as { tiles: RasterManifestTileRow[] };
  const landcover = JSON.parse(readFileSync(join(GEO_DATA, "landcover", "manifest.json"), "utf8")) as { tiles: RasterManifestTileRow[] };
  const built = createRasterSampling({
    readTile: (product, tileFile) => {
      try {
        return new Uint8Array(readFileSync(join(GEO_DATA, product, tileFile)));
      } catch {
        return null; // terrain tiles are intentionally untracked (FND-P5)
      }
    },
    terrainTiles: terrain.tiles,
    landcoverTiles: landcover.tiles,
  });
  if ("samplePoint" in built) return built;
  throw new Error(built.error.detail);
}

// ---------------------------------------------------------------------------
// entry 1 — province by ID (cases 1-5)
// ---------------------------------------------------------------------------
describe("TC-0452 api contract — province-by-id (WBS-008065)", () => {
  it("1. the entry is published typed and live, and the whole list passes checkQueryApiEntries (>= 6 entries, 0 untyped)", () => {
    const e = entry("province-by-id");
    expect(e.typed).toBe(true);
    expect(e.home).toBe("@farmandeh/geo api.ts");
    expect(e.signature).toContain("provinceById");
    expect(checkQueryApiEntries()).toEqual([]); // 0 untyped entries
    expect(GEO_QUERY_API_ENTRIES.length).toBeGreaterThanOrEqual(6);
    expect(GEO_QUERY_API_VERSION).toBe(1);
    expect(typeof provinceById).toBe("function");
  });

  it("2. finds the validated record by its stable neId — pure: the same query answers identically 3x", () => {
    const first = provinceById(RECORDS, 1159307726);
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.record?.neId).toBe(1159307726);
      expect(first.record?.name).toBe("Beta");
    }
    for (let i = 0; i < 3; i += 1) {
      expect(provinceById(RECORDS, 1159307726)).toEqual(first);
    }
  });

  it("3. an absent id answers record: null (a miss is an answer, not an error)", () => {
    const r = provinceById(RECORDS, 999999999);
    expect(r).toEqual({ ok: true, record: null });
    const empty = provinceById([], 1159307725);
    expect(empty).toEqual({ ok: true, record: null });
  });

  it("4. out-of-domain ids are the typed GEO-API-ID-INVALID refusal (0, negative, fractional, NaN, 2^32)", () => {
    for (const bad of [0, -1, 1.5, Number.NaN, 4294967296]) {
      const r = provinceById(RECORDS, bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-API-ID-INVALID");
    }
  });

  it("5. the returned record is the caller's own object — no copy, no mutation, stable identity", () => {
    const r = provinceById(RECORDS, 1159307727);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.record).toBe(RECORDS[2]);
  });
});

// ---------------------------------------------------------------------------
// entry 2 — containing province (cases 6-10)
// ---------------------------------------------------------------------------
describe("TC-0452 api contract — containing-province (WBS-008065)", () => {
  it("6. the entry is published typed and live", () => {
    const e = entry("containing-province");
    expect(e.typed).toBe(true);
    expect(e.home).toBe("@farmandeh/geo spatial-index.ts");
    expect(e.signature).toContain("queryProvinceAt");
    expect(typeof buildSpatialIndex).toBe("function");
  });

  it("7. a point inside a province answers its id — pure: the same query answers identically twice", () => {
    const built = buildSpatialIndex(HOLE_FEATURES);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const first = built.index.queryProvinceAt(1, 1); // inside province 1, outside the hole
    expect(first).toEqual({ ok: true, provinceId: 1 });
    expect(built.index.queryProvinceAt(1, 1)).toEqual(first);
  });

  it("8. a point at sea / outside every province answers provinceId: null", () => {
    const built = buildSpatialIndex(HOLE_FEATURES);
    if (!built.ok) return;
    expect(built.index.queryProvinceAt(50, 50)).toEqual({ ok: true, provinceId: null });
  });

  it("9. even-odd holes: a point inside the enclave (province 2) answers 2, never the surrounding province 1", () => {
    const built = buildSpatialIndex(HOLE_FEATURES);
    if (!built.ok) return;
    expect(built.index.queryProvinceAt(5, 5)).toEqual({ ok: true, provinceId: 2 });
  });

  it("10. out-of-domain points are the typed GEO-SPX-QUERY-INVALID refusal", () => {
    const built = buildSpatialIndex(HOLE_FEATURES);
    if (!built.ok) return;
    for (const [lon, lat] of [[181, 0], [-180.5, 0], [0, 91], [0, -90.5], [Number.NaN, 0]] as const) {
      const r = built.index.queryProvinceAt(lon, lat);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SPX-QUERY-INVALID");
    }
  });
});

// ---------------------------------------------------------------------------
// entry 3 — neighbours (cases 11-15)
// ---------------------------------------------------------------------------
describe("TC-0452 api contract — neighbours (WBS-008065)", () => {
  it("11. the entry is published typed and live", () => {
    const e = entry("neighbours");
    expect(e.typed).toBe(true);
    expect(e.home).toBe("@farmandeh/geo graph-query.ts");
    expect(e.signature).toContain("neighboursOf");
    expect(typeof buildGraphQueryIndex).toBe("function");
  });

  it("12. answers the ascending GEO.020 edge list of a known province over the chain graph", () => {
    const built = buildGraphQueryIndex(chainGraph());
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const r = built.index.neighboursOf(101);
    expect(r).toEqual({ ok: true, neighbours: [100, 102] });
  });

  it("13. an unknown province id is the typed GEO-GQ-NEIGHBOUR-UNKNOWN refusal; a non-uint32 id is GEO-GQ-NODE-INVALID", () => {
    const built = buildGraphQueryIndex(chainGraph());
    if (!built.ok) return;
    const unknown = built.index.neighboursOf(999);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe("GEO-GQ-NEIGHBOUR-UNKNOWN");
    const invalid = built.index.neighboursOf(1.5);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe("GEO-GQ-NODE-INVALID");
  });

  it("14. an island province answers the empty list (ok, not an error)", () => {
    const built = buildGraphQueryIndex(chainGraph());
    if (!built.ok) return;
    expect(built.index.neighboursOf(200)).toEqual({ ok: true, neighbours: [] });
  });

  it("15. order normalisation: any input node/neighbour order answers the identical ascending list", () => {
    const a = buildGraphQueryIndex(chainGraph());
    const reversed = buildGraphQueryIndex({
      nodes: chainGraph().nodes
        .slice()
        .reverse()
        .map((n) => ({ provinceId: n.provinceId, neighbours: n.neighbours.slice().reverse() })),
    });
    if (!a.ok || !reversed.ok) return;
    expect(reversed.index.neighboursOf(101)).toEqual(a.index.neighboursOf(101));
    expect(reversed.index.provinceIds).toEqual(a.index.provinceIds);
  });
});

// ---------------------------------------------------------------------------
// entry 4 — hop distance (cases 16-20)
// ---------------------------------------------------------------------------
describe("TC-0452 api contract — hop-distance (WBS-008065)", () => {
  it("16. the entry is published typed and live", () => {
    const e = entry("hop-distance");
    expect(e.typed).toBe(true);
    expect(e.home).toBe("@farmandeh/geo graph-query.ts");
    expect(e.signature).toContain("hopDistance");
  });

  it("17. the distance of a province to itself is 0", () => {
    const built = buildGraphQueryIndex(chainGraph());
    if (!built.ok) return;
    expect(built.index.hopDistance(101, 101)).toEqual({ ok: true, hops: 0 });
  });

  it("18. adjacent provinces are 1 hop; the chain endpoints 100 -> 103 are 3 hops (the shortest path)", () => {
    const built = buildGraphQueryIndex(chainGraph());
    if (!built.ok) return;
    expect(built.index.hopDistance(100, 101)).toEqual({ ok: true, hops: 1 });
    expect(built.index.hopDistance(100, 103)).toEqual({ ok: true, hops: 3 });
    expect(built.index.hopDistance(103, 100)).toEqual({ ok: true, hops: 3 }); // symmetric
  });

  it("19. an unreachable pair (the island) answers hops: null — an ANSWER, not an error", () => {
    const built = buildGraphQueryIndex(chainGraph());
    if (!built.ok) return;
    expect(built.index.hopDistance(100, 200)).toEqual({ ok: true, hops: null });
  });

  it("20. unknown ids are typed refusals (never a silent null)", () => {
    const built = buildGraphQueryIndex(chainGraph());
    if (!built.ok) return;
    const r = built.index.hopDistance(100, 999);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("GEO-GQ-NEIGHBOUR-UNKNOWN");
  });
});

// ---------------------------------------------------------------------------
// entry 5 — raster sampling (cases 21-25)
// ---------------------------------------------------------------------------
describe("TC-0452 api contract — raster-sampling (WBS-008065)", () => {
  it("21. the entry is published typed and live", () => {
    const e = entry("raster-sampling");
    expect(e.typed).toBe(true);
    expect(e.home).toBe("@farmandeh/geo sample.ts");
    expect(e.signature).toContain("createRasterSampling");
    expect(typeof createRasterSampling).toBe("function");
  });

  it("22. a point sample answers the well-formed shape: cell coordinates + explicit sampled/unknown values (never a silent null)", () => {
    const s = samplingService();
    const r = s.samplePoint(53.25, 32.25); // central Iran — land in both products
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Number.isInteger(r.result.cellRow)).toBe(true);
    expect(Number.isInteger(r.result.cellCol)).toBe(true);
    // elevation: either sampled (a finite metre value) or unknown WITH a reason
    const elev = r.result.elevation;
    if (elev.status === "sampled") expect(Number.isFinite(elev.valueM)).toBe(true);
    else expect(["tile-absent", "sentinel-cell"]).toContain(elev.reason);
    // land cover: either sampled (a legend class) or unknown WITH a reason
    const lc = r.result.landCover;
    if (lc.status === "sampled") expect(Number.isInteger(lc.classId)).toBe(true);
    else expect(["tile-absent", "sentinel-cell"]).toContain(lc.reason);
  });

  it("23. the tile-id mapping is the independent 5-degree computation r{row}c{col}", () => {
    const s = samplingService();
    for (const [lon, lat] of [[53.25, 32.25], [-13.1, 8.4], [100.5, -6.2]] as const) {
      const r = s.samplePoint(lon, lat);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const row = Math.floor((90 - lat) / 5);
      const col = Math.floor((lon + 180) / 5);
      expect(r.result.tileId).toBe(`r${String(row).padStart(2, "0")}c${String(col).padStart(2, "0")}`);
    }
  });

  it("24. out-of-grid coordinates are the typed GEO-SAMPLE-OUT-OF-GRID refusal", () => {
    const s = samplingService();
    for (const [lon, lat] of [[180.0, 0.0], [0.0, 90.0], [0.0, -90.0], [200, 0], [0, Number.NaN]] as const) {
      const r = s.samplePoint(lon, lat);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SAMPLE-OUT-OF-GRID");
    }
  });

  it("25. the per-province aggregate over a 0.5-degree land square: 3600 geometry cells, land-cover shares summing to 1", () => {
    const s = samplingService();
    const agg = s.aggregateProvince({
      provinceId: 999999,
      name: "contract-square",
      geometry: { type: "Polygon", coordinates: [[[53.0, 32.0], [53.5, 32.0], [53.5, 32.5], [53.0, 32.5], [53.0, 32.0]]] },
    });
    expect(agg.ok).toBe(true);
    if (!agg.ok) return;
    expect(agg.aggregate.geometryCells).toBe(3600);
    expect(agg.aggregate.landCoverCells).toBe(3600);
    const shareSum = agg.aggregate.landCoverShares.reduce((acc, share) => acc + share.share, 0);
    expect(Math.abs(shareSum - 1)).toBeLessThan(1e-6); // shares are rounded to 6 decimals (the contract's precision)
  });
});

// ---------------------------------------------------------------------------
// entry 6 — the selection event (cases 26-30)
// ---------------------------------------------------------------------------
describe("TC-0452 api contract — the selection event (WBS-008065)", () => {
  it("26. the entry is published typed and live: the hub carries the three UIX-consumed map events", () => {
    const e = entry("map-events");
    expect(e.typed).toBe(true);
    expect(e.home).toBe("@farmandeh/render-map events.ts");
    expect(e.signature).toContain("emitProvinceSelected");
    expect(typeof createMapEventHub).toBe("function");
  });

  it("27. one emitProvinceSelected delivers EXACTLY ONE event to EACH subscriber, in subscription order, with the exact payload", () => {
    const hub = createMapEventHub();
    const deliveries: string[] = [];
    hub.on("province-selected", (e) => deliveries.push(`a:${e.provinceId}`));
    hub.on("province-selected", (e) => deliveries.push(`b:${e.provinceId}`));
    const emit = hub.emitProvinceSelected("1159307726");
    expect(emit.ok).toBe(true);
    expect(deliveries).toEqual(["a:1159307726", "b:1159307726"]); // exactly one each, in order
  });

  it("28. the payload is plain JSON — a round-trip survives, zero engine objects (rule 5)", () => {
    const hub = createMapEventHub();
    let received: unknown = null;
    hub.on("province-selected", (e) => { received = JSON.parse(JSON.stringify(e)); });
    hub.emitProvinceSelected("1159307725");
    expect(received).toEqual({ type: "province-selected", provinceId: "1159307725" });
  });

  it("29. an empty province id is the typed RM-EVENT-EMPTY-ID refusal — zero deliveries", () => {
    const hub = createMapEventHub();
    let deliveries = 0;
    hub.on("province-selected", () => { deliveries += 1; });
    const emit = hub.emitProvinceSelected("");
    expect(emit.ok).toBe(false);
    if (!emit.ok) expect(emit.error.code).toBe("RM-EVENT-EMPTY-ID");
    expect(deliveries).toBe(0);
  });

  it("30. the snapshot rule: unsubscribing mid-emit still receives the in-flight event; the next emit reaches only the remaining subscriber", () => {
    const hub = createMapEventHub();
    const seenByA: string[] = [];
    const seenByB: string[] = [];
    const unsubA = hub.on("province-selected", (e) => {
      seenByA.push(e.provinceId);
      unsubA.unsubscribe(); // mid-emit unsubscribe
    });
    hub.on("province-selected", (e) => seenByB.push(e.provinceId));
    hub.emitProvinceSelected("p1");
    hub.emitProvinceSelected("p2");
    expect(seenByA).toEqual(["p1"]); // the in-flight event was delivered
    expect(seenByB).toEqual(["p1", "p2"]); // B keeps receiving; A is gone
  });
});
