/**
 * @tst-id TC-0435
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,LG,DA
 * @tst-requirement WBS-008041
 * @tst-wbs WBS-008041
 * @tst-owner GEO
 * @tst-status active
 *
 * The GEO diagnostics report generator (WBS-008041 acceptance):
 *
 *  - SYNTHETIC fixtures: the report lists province count, per-tier size
 *    in MB, validation error counts and adjacency statistics; every
 *    field of the fixed shape is present on every run (0 missing
 *    fields), including when a value is 0;
 *  - DETERMINISM: 3 of 3 repeated runs over the same sources give the
 *    byte-identical report (no clock, no entropy, no timestamps);
 *  - the COMMITTED DATASET locks: 4,589 provinces; the 71 documented
 *    topology gaps (the known Natural Earth work-list, WBS-008027) with
 *    0 overlaps; 10,769 adjacency edges and 261 islands (the WBS-008021
 *    locks); the per-tier sizes cross-checked against the committed
 *    lod-tiers report (independent artifact, same numbers);
 *  - the COMMAND (cli.ts) writes the same report the generator produces
 *    (the run log evidence: file content == in-process serialisation).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  generateGeoDiagnostics,
  serializeGeoDiagnostics,
  type GeoDiagnosticsReport,
  type GeoDiagnosticsSources,
} from "../src/diagnostics.ts";
import { loadProvinceFeatures, loadTierSources } from "../src/loader.ts";
import type { GeoJsonPolygonGeometry } from "@farmandeh/geo/src/index.ts";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const GEO_DIR = join(REPO_ROOT, "data", "geo");

// ---- synthetic fixtures ------------------------------------------------------

/** A closed square ring at (x, y). */
function square(x: number, y: number, size = 4): number[][] {
  return [
    [x, y],
    [x, y + size],
    [x + size, y + size],
    [x + size, y],
    [x, y],
  ];
}

function polygon(coordinates: number[][][]): GeoJsonPolygonGeometry {
  return { type: "Polygon", coordinates };
}

/** Two adjacent squares sharing one full edge + one detached island. */
function syntheticSources(): GeoDiagnosticsSources {
  const west = polygon([square(0, 0)]);
  const east = polygon([square(4, 0)]);
  const island = polygon([square(100, 100)]);
  return {
    provinces: [
      { provinceId: 1, geometry: west },
      { provinceId: 2, geometry: east },
      { provinceId: 3, geometry: island },
    ],
    tiers: [
      // the world tier carries a 20KB note so the MB math is assertable
      // (20,000+ bytes -> 0.02 MB at 2 decimals — rule D4: measured)
      {
        tier: "world",
        json: JSON.stringify({
          note: "x".repeat(20_000),
          features: [{ geometry: west }, { geometry: east }, { geometry: island }],
        }),
      },
      { tier: "city", json: JSON.stringify({ features: [{ geometry: west }, { geometry: east }, { geometry: island }] }) },
    ],
  };
}

/** Walk the report's fixed shape and collect every MISSING field. */
function missingFields(report: GeoDiagnosticsReport): string[] {
  const missing: string[] = [];
  const check = (scope: string, value: unknown, fields: readonly string[]): void => {
    if (typeof value !== "object" || value === null) {
      missing.push(`${scope} (not an object)`);
      return;
    }
    for (const f of fields) {
      if ((value as Record<string, unknown>)[f] === undefined) missing.push(`${scope}.${f}`);
    }
  };
  check("report", report, ["type", "provinceCount", "tiers", "topology", "adjacency"]);
  check("report.topology", report.topology, [
    "issueCount", "openRingCount", "degenerateRingCount", "selfIntersectionCount",
    "overlapCount", "gapCount", "featureCount", "nullGeometryCount", "ringCount",
    "sharedEdgeCount", "boundaryEdgeCount", "multiUseEdgeCount",
  ]);
  check("report.adjacency", report.adjacency, [
    "featureCount", "edgeCount", "islandCount", "enclosureCount",
    "shortestSharedBorderM", "longestSharedBorderM",
  ]);
  for (const row of report.tiers) {
    check(`report.tiers[${row.tier}]`, row, ["tier", "sizeMb", "featureCount", "vertexCount"]);
  }
  return missing;
}

describe("TC-0435 geo diagnostics report — synthetic fixtures (WBS-008041)", () => {
  it("lists province count, tier sizes, validation errors and adjacency statistics with 0 missing fields", () => {
    const report = generateGeoDiagnostics(syntheticSources());
    expect(missingFields(report)).toEqual([]);
    expect(report.type).toBe("farmandeh/geo-diagnostics@1");
    expect(report.provinceCount).toBe(3);
    // two adjacent squares: 1 shared edge, 1 island, 0 topology issues
    expect(report.adjacency.edgeCount).toBe(1);
    expect(report.adjacency.islandCount).toBe(1);
    expect(report.topology.issueCount).toBe(0);
    expect(report.topology.gapCount).toBe(0);
    expect(report.topology.overlapCount).toBe(0);
    // the tier rows carry the computed size and counts
    expect(report.tiers.length).toBe(2);
    for (const row of report.tiers) {
      expect(row.featureCount).toBe(3);
      expect(row.vertexCount).toBe(15); // 3 squares x 5 positions (closing included)
    }
    // the MB math: 20,000+ note bytes -> 0.02 MB at 2 decimals
    expect(report.tiers[0]!.sizeMb).toBe(0.02);
    // the tiny city tier rounds to 0.00 MB — the field is present, never missing
    expect(report.tiers[1]!.sizeMb).toBe(0);
  });

  it("keeps every field present when values are 0 (empty sources)", () => {
    const report = generateGeoDiagnostics({ provinces: [], tiers: [] });
    expect(missingFields(report)).toEqual([]);
    expect(report.provinceCount).toBe(0);
    expect(report.tiers).toEqual([]);
    expect(report.adjacency.edgeCount).toBe(0);
    expect(report.topology.featureCount).toBe(0);
  });

  it("3 of 3 repeated runs give the byte-identical report", () => {
    const sources = syntheticSources();
    const runs: string[] = [];
    for (let i = 0; i < 3; i++) {
      runs.push(serializeGeoDiagnostics(generateGeoDiagnostics(sources)));
    }
    expect(runs[0]).toBe(runs[1]);
    expect(runs[1]).toBe(runs[2]);
  });

  it("reports the topology validation errors of a damaged fixture", () => {
    // an open ring (first != last) is a typed GEO-TOPO-RING-OPEN finding
    const open: number[][] = [
      [0, 0],
      [0, 4],
      [4, 4],
      [4, 0],
      [0, 0.5],
    ];
    const sources: GeoDiagnosticsSources = {
      provinces: [{ provinceId: 9, geometry: polygon([open]) }],
      tiers: [],
    };
    const report = generateGeoDiagnostics(sources);
    expect(report.topology.openRingCount).toBe(1);
    expect(report.topology.issueCount).toBe(1);
    expect(missingFields(report)).toEqual([]);
  });
});

describe("TC-0435 geo diagnostics report — the committed dataset (WBS-008041)", () => {
  it("locks the dataset numbers and cross-checks the tier sizes against the committed lod report", { timeout: process.env.FARMANDEH_COVERAGE ? 600_000 : 120_000 }, () => {
    const sources: GeoDiagnosticsSources = {
      provinces: loadProvinceFeatures(GEO_DIR),
      tiers: loadTierSources(GEO_DIR),
    };
    const report = generateGeoDiagnostics(sources);
    expect(missingFields(report)).toEqual([]);

    // province count (the committed 4,589 admin-1 features)
    expect(report.provinceCount).toBe(4_589);

    // validation errors: the 71 documented Natural Earth gaps, 0 overlaps
    expect(report.topology.gapCount).toBe(71);
    expect(report.topology.overlapCount).toBe(0);
    expect(report.topology.issueCount).toBe(71);
    expect(report.topology.featureCount).toBe(4_589);
    expect(report.topology.ringCount).toBe(8_497);

    // adjacency statistics (the WBS-008021 locks)
    expect(report.adjacency.featureCount).toBe(4_589);
    expect(report.adjacency.edgeCount).toBe(10_769);
    expect(report.adjacency.islandCount).toBe(261);

    // per-tier sizes cross-checked against the INDEPENDENT committed
    // lod-tiers report (same numbers from a different artifact). The
    // vertexCount is this tool's own convention (total ring positions,
    // closing coordinate included) so it is >= the LOD report's
    // distinct-vertex count (which also drops within-tolerance
    // duplicates); sizeMb and featureCount are convention-free equalities.
    const lodReport = JSON.parse(readFileSync(join(GEO_DIR, "reports", "lod-tiers.json"), "utf8")) as {
      rows: { tier: string; featureCount: number; outputVertexCount: number; jsonMB: number }[];
    };
    expect(report.tiers.length).toBe(4);
    for (const row of report.tiers) {
      const committed = lodReport.rows.find((r) => r.tier === row.tier);
      expect(committed).toBeDefined();
      expect(row.featureCount).toBe(committed!.featureCount);
      expect(row.sizeMb).toBe(committed!.jsonMB);
      expect(row.sizeMb).toBeGreaterThan(0);
      expect(row.vertexCount).toBeGreaterThanOrEqual(committed!.outputVertexCount);
    }
    // monotonic sizes: world <= regional <= province <= city
    const sizes = report.tiers.map((t) => t.sizeMb);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]!).toBeGreaterThanOrEqual(sizes[i - 1]!);

    // determinism over the real dataset: a second run is byte-identical
    const again = serializeGeoDiagnostics(generateGeoDiagnostics(sources));
    expect(again).toBe(serializeGeoDiagnostics(report));
  });

  // The CLI spawns a CHILD process that re-loads the full dataset — under
  // coverage instrumentation (FARMANDEH_COVERAGE=1) the parent worker plus
  // the child exceed the runner's memory and the OOM killer SIGKILLs the
  // worker (observed: diagnostics + lod workers both killed). The COMMAND
  // itself is exercised uninstrumented on the fast stage here, and the
  // P05-RV-7 review runs it 3x fresh outside vitest — so the coverage run
  // skips this spawn (the same precedent as the PB microbenchmark,
  // packages/test-utils/tests/perf-hooks.test.ts).
  it.skipIf(process.env.FARMANDEH_COVERAGE === "1")(
    "the COMMAND writes the same report the generator produces (run log)",
    { timeout: process.env.FARMANDEH_COVERAGE ? 600_000 : 120_000 },
    () => {
    const output = join(REPO_ROOT, "tests", "artifacts", "geo-diagnostics-run.json");
    execFileSync(process.execPath, [join(import.meta.dirname, "..", "src", "cli.ts"), output], {
      cwd: REPO_ROOT,
      stdio: "pipe",
    });
    const written = JSON.parse(readFileSync(output, "utf8")) as GeoDiagnosticsReport;
    const inProcess = generateGeoDiagnostics({
      provinces: loadProvinceFeatures(GEO_DIR),
      tiers: loadTierSources(GEO_DIR),
    });
    expect(written).toEqual(inProcess);
    expect(missingFields(written)).toEqual([]);
  });
});
