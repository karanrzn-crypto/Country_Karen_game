/**
 * @tst-id TC-0427
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008056
 * @tst-wbs WBS-008056
 * @tst-owner GEO
 * @tst-status active
 *
 * Chokepoint on-water and coastline-closure validation (WBS-008056
 * acceptance):
 *
 *  - synthetic fixtures: 20/20 seeded on-land strait positions flagged
 *    (GEO-HYD-CHOKE-ON-LAND) with the record id, position index and
 *    boundary distance in the detail; the shore-tolerance window accepts
 *    a near-shore inside position within the documented tolerance and
 *    rejects it beyond; 10/10 seeded open coastline rings flagged
 *    (closed mark with an open ring, GEO-HYD-COAST-RING-OPEN); 0 false
 *    positives on 10 seeded known-correct straits; null coastline
 *    geometry and structural input errors refused; canals exempt BY RULE
 *    (census row, never an issue) — including a canal deep inland;
 *  - the committed dataset locks: all 12 strait positions on water, the
 *    2 canal positions exempt (Suez, Panama), 1,428 coastlines with
 *    1,404 closed marks all really closed and 24 open marks census rows,
 *    0 issues, 0 mark mismatches in either direction.
 */
import { describe, expect, it } from "vitest";
import {
  validateHydrography,
  type HydroChokepointRecord,
  type HydroCoastlineRecord,
} from "../src/hydro-validate.ts";
import {
  loadChokepoints,
  loadHydrography,
  loadProvinces,
} from "./geo-data-helper.ts";

/** A small square land province around (lon0, lat0). */
const landSquare = (lon0: number, lat0: number) => ({
  provinceId: 900001,
  geometry: {
    type: "Polygon" as const,
    coordinates: [
      [
        [lon0 - 1, lat0 - 1],
        [lon0 + 1, lat0 - 1],
        [lon0 + 1, lat0 + 1],
        [lon0 - 1, lat0 + 1],
        [lon0 - 1, lat0 - 1],
      ],
    ],
  },
});

describe("TC-0427 hydro validation — synthetic fixtures (WBS-008056)", () => {
  const land = [landSquare(10, 10)];

  it("flags 20 of 20 seeded on-land strait positions with typed errors", () => {
    const records: HydroChokepointRecord[] = [];
    for (let i = 0; i < 20; i++) {
      // all 20 inside the land square, spread over the interior
      records.push({
        id: `strait-${i}`,
        expectOnWater: true,
        positions: [[9.9 + i * 0.01, 9.9 + (i % 5) * 0.04]],
      });
    }
    const r = validateHydrography(records, [], land);
    expect(r.ok).toBe(false);
    const onLand = r.issues.filter((i) => i.code === "GEO-HYD-CHOKE-ON-LAND");
    expect(onLand.length).toBe(20);
    for (const issue of onLand) {
      expect(issue.recordId).toMatch(/^strait-\d+$/);
      expect(issue.rule).toBe("chokepoint.on-water");
      expect(issue.positionIndex).toBe(0);
      expect(issue.detail).toContain("province 900001");
    }
    expect(r.census.straitPositionsChecked).toBe(20);
    expect(r.census.straitPositionsOnLand).toBe(20);
    expect(r.census.straitPositionsOnWater).toBe(0);
  });

  it("accepts a near-shore position within the documented tolerance and rejects beyond it", () => {
    // 0.002 deg east of the square's west edge (10-1=9): ~220 m inland
    const nearShore: HydroChokepointRecord[] = [
      { id: "near-shore", expectOnWater: true, positions: [[9.002, 10]] },
    ];
    const strict = validateHydrography(nearShore, [], land, { shoreToleranceM: 0 });
    expect(strict.ok).toBe(false);
    expect(strict.issues[0]!.code).toBe("GEO-HYD-CHOKE-ON-LAND");
    expect(strict.census.straitPositionsOnLand).toBe(1);

    const tolerant = validateHydrography(nearShore, [], land, { shoreToleranceM: 500 });
    expect(tolerant.ok).toBe(true);
    expect(tolerant.census.straitPositionsWithinShoreTolerance).toBe(1);
    expect(tolerant.shoreToleranceM).toBe(500);

    // far inland is rejected even with a generous tolerance
    const deep: HydroChokepointRecord[] = [
      { id: "deep", expectOnWater: true, positions: [[10, 10]] },
    ];
    const generous = validateHydrography(deep, [], land, { shoreToleranceM: 500 });
    expect(generous.ok).toBe(false);
    expect(generous.issues[0]!.code).toBe("GEO-HYD-CHOKE-ON-LAND");
    expect(generous.census.straitPositionsOnLand).toBe(1);
  });

  it("has 0 false positives on 10 seeded known-correct straits", () => {
    const records: HydroChokepointRecord[] = [];
    for (let i = 0; i < 10; i++) {
      // far from the land square (which spans lon/lat 9..11)
      records.push({
        id: `good-${i}`,
        expectOnWater: true,
        positions: [[40 + i * 5, -20 + (i % 3) * 20]],
      });
    }
    const r = validateHydrography(records, [], land);
    expect(r.ok).toBe(true);
    expect(r.issues).toEqual([]);
    expect(r.census.straitPositionsChecked).toBe(10);
    expect(r.census.straitPositionsOnWater).toBe(10);
  });

  it("flags 10 of 10 open coastline rings (closed mark, open geometry)", () => {
    const coasts: HydroCoastlineRecord[] = [];
    for (let i = 0; i < 10; i++) {
      coasts.push({
        srcId: `coast-${i}`,
        closed: true,
        lines: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ], // open: last != first
        ],
      });
    }
    const r = validateHydrography([], coasts, land);
    expect(r.ok).toBe(false);
    const open = r.issues.filter((i) => i.code === "GEO-HYD-COAST-RING-OPEN");
    expect(open.length).toBe(10);
    for (const issue of open) {
      expect(issue.recordId).toMatch(/^coast-\d+$/);
      expect(issue.rule).toBe("coastline.closed-mark");
      expect(issue.lineIndex).toBe(0);
    }
    expect(r.census.coastMarkedClosed).toBe(10);
    expect(r.census.coastMarkMatchesGeometry).toBe(0);
    expect(r.census.coastMarkMismatches).toBe(10);
  });

  it("treats open-marked coastlines as census rows and closed rings as consistent", () => {
    const coasts: HydroCoastlineRecord[] = [
      {
        srcId: "open-marked",
        closed: false,
        lines: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
        ],
      },
      {
        srcId: "closed-marked",
        closed: true,
        lines: [
          [
            [5, 5],
            [6, 5],
            [6, 6],
            [5, 5],
          ],
        ],
      },
    ];
    const r = validateHydrography([], coasts, land);
    expect(r.ok).toBe(true);
    expect(r.census.coastMarkedOpen).toBe(1);
    expect(r.census.coastMarkedClosed).toBe(1);
    expect(r.census.coastMarkMatchesGeometry).toBe(2);
    expect(r.census.coastMarkMismatches).toBe(0);
  });

  it("refuses null coastline geometry and structural input errors", () => {
    const r = validateHydrography(
      [],
      [{ srcId: "null-geom", closed: true, lines: null }],
      land,
    );
    expect(r.ok).toBe(false);
    expect(r.issues[0]!.code).toBe("GEO-HYD-COAST-NULL-GEOMETRY");
    expect(r.issues[0]!.recordId).toBe("null-geom");

    const badPos = validateHydrography(
      [{ id: "bad", expectOnWater: true, positions: [[999, 0]] }],
      [],
      land,
    );
    expect(badPos.ok).toBe(false);
    expect(badPos.issues[0]!.code).toBe("GEO-HYD-CHOKE-POSITION-INVALID");
  });

  it("exempts canals BY RULE (census row, never an issue) — even deep inland", () => {
    const canals: HydroChokepointRecord[] = [
      { id: "suez-like", expectOnWater: false, positions: [[10, 10]] }, // centre of the land square
      { id: "panama-like", expectOnWater: false, positions: [[10.5, 10.5]] },
    ];
    const r = validateHydrography(canals, [], land);
    expect(r.ok).toBe(true);
    expect(r.issues).toEqual([]);
    expect(r.census.canalPositionsExempt).toBe(2);
    expect(r.census.straitPositionsChecked).toBe(0);
  });

  it("emits issues in canonical order (code, recordId, position index)", () => {
    const records: HydroChokepointRecord[] = [
      { id: "b", expectOnWater: true, positions: [[10, 10], [10.5, 10.5]] },
      { id: "a", expectOnWater: true, positions: [[10, 10]] },
    ];
    const r = validateHydrography(records, [], land);
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => `${i.recordId}:${i.positionIndex}`)).toEqual([
      "a:0",
      "b:0",
      "b:1",
    ]);
  });
});

describe("TC-0427 hydro validation — committed dataset locks (WBS-008056)", () => {
  const provinces = loadProvinces();
  const land: {
    provinceId: number;
    geometry: NonNullable<(typeof provinces)[number]["geometry"]>;
  }[] = [];
  for (const f of provinces) {
    if (f.geometry === null) continue;
    land.push({ provinceId: f.properties.neId, geometry: f.geometry });
  }
  const chokepoints = loadChokepoints();
  const hydro = loadHydrography();

  it("holds the committed chokepoints: 12 straits on water, 2 canals exempt, 0 issues", () => {
    const records: HydroChokepointRecord[] = chokepoints.map((cp) => ({
      id: cp.id,
      expectOnWater: cp.class === "strait",
      positions: [[cp.lon, cp.lat] as [number, number]],
    }));
    const r = validateHydrography(records, [], land);
    expect(r.ok).toBe(true);
    expect(r.issues).toEqual([]);
    expect(r.census.straitPositionsChecked).toBe(12);
    expect(r.census.straitPositionsOnWater).toBe(12);
    expect(r.census.straitPositionsOnLand).toBe(0);
    expect(r.census.canalPositionsExempt).toBe(2);
    // the two exempt canals are the Suez and Panama canals (documented)
    const canalIds = chokepoints
      .filter((cp) => cp.class === "canal")
      .map((cp) => cp.id)
      .sort();
    expect(canalIds).toEqual(["panama-canal", "suez-canal"]);
  }, 120000);

  it("holds the committed coastlines: 1,404 closed marks all really closed, 24 open marks, 0 mismatches", () => {
    const coasts: HydroCoastlineRecord[] = hydro
      .filter((f) => f.properties.class === "coastline")
      .map((f) => {
        const g = f.geometry as { type: string; coordinates: number[][] | number[][][] } | null;
        const lines = g
          ? g.type === "LineString"
            ? [g.coordinates as number[][]]
            : (g.coordinates as number[][][])
          : null;
        return {
          srcId: f.properties.srcId,
          closed: (f.properties as { closed: boolean }).closed,
          lines: lines as HydroCoastlineRecord["lines"],
        };
      });
    expect(coasts.length).toBe(1428);
    const r = validateHydrography([], coasts, land);
    expect(r.ok).toBe(true);
    expect(r.issues).toEqual([]);
    expect(r.census.coastFeaturesChecked).toBe(1428);
    expect(r.census.coastMarkedClosed).toBe(1404);
    expect(r.census.coastMarkedOpen).toBe(24);
    expect(r.census.coastMarkMatchesGeometry).toBe(1428);
    expect(r.census.coastMarkMismatches).toBe(0);
  }, 120000);
});
