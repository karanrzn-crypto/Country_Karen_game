/**
 * diagnostics.ts — the GEO diagnostics report generator (WBS-008041).
 *
 * Produces ONE machine-readable JSON report for the lab and the build,
 * listing exactly the four acceptance fields — and nothing interactive
 * (dashboards are explicitly out of scope):
 *
 *   - PROVINCE COUNT — the loaded province features (the committed
 *     dataset's admin-1 provinces);
 *   - GEOMETRY SIZE PER TIER — the four LOD tier geometries (WBS-008020)
 *     with their JSON size in MB (2 decimals), feature and vertex counts;
 *   - VALIDATION ERRORS — the WBS-008018 topology validator's issue
 *     counts over the province features (per typed code + edge totals);
 *   - ADJACENCY STATISTICS — the WBS-008021 graph's edge count, island
 *     count, enclosure count and shared-border extremes.
 *
 * The report has a FIXED shape: every field is always present in every
 * run (a value may be 0, never missing — the acceptance's "0 missing
 * fields"), and there is deliberately NO timestamp or environment data:
 * the same input sources produce the byte-identical report, which the
 * acceptance locks as "3 of 3 repeated runs give identical output".
 *
 * The generator is a PURE function of its sources (determinism, CS-05);
 * the loading of the committed artifacts (brotli blobs + manifest
 * verification) lives in cli.ts so tests can drive the generator with
 * any fixture.
 *
 * Imports: the @farmandeh/geo data package via its explicit src subpath
 * (the leaf has no exports map yet; the ADR-0002 amendment of 2026-12-29
 * grants this member exactly that one product edge).
 */
import { validateTopology, buildAdjacencyGraph, utf8ByteLength } from "@farmandeh/geo/src/index.ts";
import type { GeoJsonPolygonGeometry } from "@farmandeh/geo/src/index.ts";

/** One loaded province feature (the committed admin-1 dataset row). */
export interface DiagnosticsProvinceFeature {
  provinceId: number;
  geometry: GeoJsonPolygonGeometry | null;
}

/** One loaded LOD tier artifact (WBS-008020's committed file). */
export interface DiagnosticsTierSource {
  tier: "world" | "regional" | "province" | "city";
  /** The tier's JSON document text (size and counts are computed from it). */
  json: string;
}

/** Everything generateGeoDiagnostics needs (loaded and verified upstream). */
export interface GeoDiagnosticsSources {
  provinces: readonly DiagnosticsProvinceFeature[];
  tiers: readonly DiagnosticsTierSource[];
}

/** The fixed per-tier row of the report. */
export interface DiagnosticsTierRow {
  tier: "world" | "regional" | "province" | "city";
  /** The tier JSON's byte size in decimal MB, 2 decimals (rule D4: measured). */
  sizeMb: number;
  featureCount: number;
  /** Total ring POSITIONS including each ring's closing coordinate (this
   *  tool's own convention — the LOD report's distinct-vertex count is
   *  lower by the closing repeats and the dropped duplicates). */
  vertexCount: number;
}

/** The topology validation block (the WBS-008018 typed code counts). */
export interface DiagnosticsTopology {
  issueCount: number;
  openRingCount: number;
  degenerateRingCount: number;
  selfIntersectionCount: number;
  overlapCount: number;
  gapCount: number;
  featureCount: number;
  nullGeometryCount: number;
  ringCount: number;
  sharedEdgeCount: number;
  boundaryEdgeCount: number;
  multiUseEdgeCount: number;
}

/** The adjacency statistics block (the WBS-008021 graph). */
export interface DiagnosticsAdjacency {
  featureCount: number;
  edgeCount: number;
  islandCount: number;
  enclosureCount: number;
  shortestSharedBorderM: number;
  longestSharedBorderM: number;
}

/** The machine-readable report (farmandeh/geo-diagnostics@1). */
export interface GeoDiagnosticsReport {
  type: "farmandeh/geo-diagnostics@1";
  provinceCount: number;
  tiers: readonly DiagnosticsTierRow[];
  topology: DiagnosticsTopology;
  adjacency: DiagnosticsAdjacency;
}

/** Count the total positions of a Polygon/MultiPolygon geometry. */
function vertexCountOf(geometry: GeoJsonPolygonGeometry | null): number {
  if (geometry === null) return 0;
  if (geometry.type === "Polygon") {
    return geometry.coordinates.reduce((sum, ring) => sum + ring.length, 0);
  }
  return geometry.coordinates.reduce(
    (sum, part) => sum + part.reduce((s, ring) => s + ring.length, 0),
    0,
  );
}

/** The per-tier rows in the frozen tier order (world, regional, province, city). */
function tierRows(sources: GeoDiagnosticsSources): DiagnosticsTierRow[] {
  const order: DiagnosticsTierRow["tier"][] = ["world", "regional", "province", "city"];
  const rows: DiagnosticsTierRow[] = [];
  for (const tier of order) {
    const source = sources.tiers.find((t) => t.tier === tier);
    if (source === undefined) continue;
    const doc = JSON.parse(source.json) as {
      features?: { geometry?: { type?: string; coordinates?: unknown } }[];
    };
    const features = Array.isArray(doc.features) ? doc.features : [];
    let vertexCount = 0;
    for (const f of features) {
      const g = f?.geometry;
      if (g === null || g === undefined) continue;
      if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
        vertexCount += (g.coordinates as number[][][]).reduce((s, ring) => s + ring.length, 0);
      } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
        vertexCount += (g.coordinates as number[][][][]).reduce(
          (s, part) => s + part.reduce((t, ring) => t + ring.length, 0),
          0,
        );
      }
    }
    rows.push({
      tier,
      sizeMb: Math.round((utf8ByteLength(source.json) / 1_000_000) * 100) / 100,
      featureCount: features.length,
      vertexCount,
    });
  }
  return rows;
}

/**
 * Generate the diagnostics report. Pure: the same sources always give
 * the identical report (no clock, no entropy, no environment — the
 * acceptance's "3 of 3 repeated runs give identical output").
 */
export function generateGeoDiagnostics(sources: GeoDiagnosticsSources): GeoDiagnosticsReport {
  // ---- province count -----------------------------------------------------
  const provinceCount = sources.provinces.length;

  // ---- per-tier geometry sizes --------------------------------------------
  const tiers = tierRows(sources);

  // ---- validation errors (topology) ----------------------------------------
  const topology = validateTopology(
    sources.provinces.map((p) => ({ name: String(p.provinceId), geometry: p.geometry })),
  );

  // ---- adjacency statistics -------------------------------------------------
  const adjacency = buildAdjacencyGraph(
    sources.provinces.flatMap((p) => (p.geometry === null ? [] : [{ provinceId: p.provinceId, geometry: p.geometry }])),
  );
  if (!adjacency.ok) throw new Error(`adjacency failed: ${adjacency.error.code} — ${adjacency.error.detail}`);

  return {
    type: "farmandeh/geo-diagnostics@1",
    provinceCount,
    tiers,
    topology: {
      issueCount: topology.issues.length,
      openRingCount: topology.counts["GEO-TOPO-RING-OPEN"],
      degenerateRingCount: topology.counts["GEO-TOPO-RING-DEGENERATE"],
      selfIntersectionCount: topology.counts["GEO-TOPO-RING-SELF-INTERSECT"],
      overlapCount: topology.counts["GEO-TOPO-FEATURES-OVERLAP"],
      gapCount: topology.counts["GEO-TOPO-COVERAGE-GAP"],
      featureCount: topology.featureCount,
      nullGeometryCount: topology.nullGeometryCount,
      ringCount: topology.ringCount,
      sharedEdgeCount: topology.sharedEdgeCount,
      boundaryEdgeCount: topology.boundaryEdgeCount,
      multiUseEdgeCount: topology.multiUseEdgeCount,
    },
    adjacency: {
      featureCount: adjacency.report.featureCount,
      edgeCount: adjacency.report.edgeCount,
      islandCount: adjacency.report.islandIds.length,
      enclosureCount: adjacency.report.partEnclosures.length,
      shortestSharedBorderM: adjacency.report.shortestSharedBorderM,
      longestSharedBorderM: adjacency.report.longestSharedBorderM,
    },
  };
}

/** Serialise the report deterministically (fixed key order, 2-space indent). */
export function serializeGeoDiagnostics(report: GeoDiagnosticsReport): string {
  return JSON.stringify(report, null, 2);
}

/** Count vertices of a province feature (exported for the tests' fixtures). */
export function diagnosticsVertexCountOf(geometry: GeoJsonPolygonGeometry | null): number {
  return vertexCountOf(geometry);
}
