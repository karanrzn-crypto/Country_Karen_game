/**
 * @tst-id TC-0412
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008016
 * @tst-wbs WBS-008016, WBS-008022, WBS-008023, WBS-008015
 * @tst-owner GEO
 * @tst-status active
 *
 * Dataset acceptance locks for the committed GEO base-data artifacts
 * (WBS-008015/16/22/23). The build pipeline (scripts/build-geo-data.mjs)
 * runs the data audits at build time; THIS suite re-locks the same
 * invariants hermetically against the committed brotli blobs, so a stale,
 * corrupted or tampered dataset can never pass the repo verify:
 *
 *  - provinces: 4300..4700 features, 100 percent non-empty names and
 *    source ids, 0 null geometries, unique neIds, and the manifest sha256
 *    matches the decompressed text (the helper enforces that on load);
 *  - hydrography: 3 classes each with a count, 100 percent sourced,
 *    every coastline marked closed or open;
 *  - chokepoints: >= 10 rows, every row with finite lon/lat in the WGS84
 *    domain, a source and a confidence tier from the 5 allowed values,
 *    0 rows without confidence;
 *  - source register: every audited source row carries version, licence
 *    name and audit verdict (0 unaudited); every source in the register is
 *    public-domain or CC0 compatible.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadChokepoints, loadHydrography, loadProvinces } from "./geo-data-helper.ts";

const GEO_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data", "geo");

const CONFIDENCE_TIERS = new Set(["documented", "estimated", "model-derived", "illustrative", "unknown"]);

describe("TC-0412 provinces dataset locks (WBS-008016)", () => {
  it("holds 4300..4700 named, sourced, non-null-geometry features", () => {
    const provinces = loadProvinces();
    expect(provinces.length).toBeGreaterThanOrEqual(4300);
    expect(provinces.length).toBeLessThanOrEqual(4700);
    const unnamed = provinces.filter((f) => !String(f.properties.name).trim()).length;
    const unsourced = provinces.filter((f) => f.properties.neId == null).length;
    const nullGeom = provinces.filter((f) => f.geometry === null).length;
    expect(unnamed).toBe(0);
    expect(unsourced).toBe(0);
    expect(nullGeom).toBe(0);
  });

  it("has unique neIds (stable source identity, no doubles)", () => {
    const provinces = loadProvinces();
    const ids = new Set(provinces.map((f) => f.properties.neId));
    expect(ids.size).toBe(provinces.length);
  });

  it("reports the same counts as the committed validation report", () => {
    const provinces = loadProvinces();
    const report = JSON.parse(
      readFileSync(join(GEO_DIR, "reports", "provinces-validation.json"), "utf8"),
    ) as { acceptance: { featureCount: number; pass: boolean }; excludedUnnamedFeatures: unknown[] };
    expect(report.acceptance.pass).toBe(true);
    expect(report.acceptance.featureCount).toBe(provinces.length);
    // 7 excluded unnamed features are documented with their ne ids
    expect(report.excludedUnnamedFeatures.length).toBe(7);
  });
});

describe("TC-0412 hydrography dataset locks (WBS-008022)", () => {
  it("covers all 3 classes, every feature sourced, coastlines marked", () => {
    const hydro = loadHydrography();
    const counts = { coastline: 0, river: 0, lake: 0 } as Record<string, number>;
    for (const f of hydro) counts[f.properties.class] = (counts[f.properties.class] ?? 0) + 1;
    expect(counts.coastline).toBeGreaterThan(0);
    expect(counts.river).toBeGreaterThan(0);
    expect(counts.lake).toBeGreaterThan(0);
    expect(hydro.filter((f) => !f.properties.srcId).length).toBe(0);
    const coast = hydro.filter((f) => f.properties.class === "coastline");
    expect(coast.length).toBeGreaterThan(0);
    expect(coast.every((f) => typeof (f.properties as { closed?: unknown }).closed === "boolean")).toBe(true);
    // the closed mark is REAL: it must match the ring-closure rule of the
    // first line ring (spot-check the first 50 coastline features)
    let checked = 0;
    for (const f of coast.slice(0, 50)) {
      const g = f.geometry as { type: string; coordinates: number[][] | number[][][] } | null;
      if (!g) continue;
      const ring = g.type === "LineString" ? g.coordinates : (g.coordinates as number[][][])[0]!;
      const closed = ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1];
      expect((f.properties as { closed: boolean }).closed).toBe(closed);
      checked += 1;
    }
    expect(checked).toBe(50);
  });
});

describe("TC-0412 chokepoint dataset locks (WBS-008023)", () => {
  it("lists >= 10 chokepoints with sourced coordinates and confidence tiers", () => {
    const rows = loadChokepoints();
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const c of rows) {
      expect(Number.isFinite(c.lat)).toBe(true);
      expect(Number.isFinite(c.lon)).toBe(true);
      expect(Math.abs(c.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(c.lon)).toBeLessThanOrEqual(180);
      expect(c.source.kind).toBe("wikidata");
      expect(c.source.entity).toMatch(/^Q\d+$/);
      expect(Number.isInteger(c.source.revision)).toBe(true);
      expect(CONFIDENCE_TIERS.has(c.confidence)).toBe(true);
    }
    expect(rows.filter((c) => !c.confidence).length).toBe(0);
    // the strategic majors must all be present
    const ids = new Set(rows.map((c) => c.id));
    for (const major of ["strait-of-hormuz", "strait-of-malacca", "suez-canal", "panama-canal", "bab-el-mandeb", "bosporus"]) {
      expect(ids.has(major), `major chokepoint ${major} present`).toBe(true);
    }
  });
});

describe("TC-0412 source register locks (WBS-008015)", () => {
  it("audits every source row: version + licence + verdict, all compatible", () => {
    const register = JSON.parse(readFileSync(join(GEO_DIR, "source-register.json"), "utf8")) as {
      audits: {
        auditId: string;
        source: { name: string; dataset: string; version: string; sha256: string; sourceClass: string };
        licence: { name: string; spdx: string | null; provenance: string };
        verdict: string;
        reviewer: string;
        date: string;
      }[];
    };
    expect(register.audits.length).toBeGreaterThanOrEqual(2);
    for (const a of register.audits) {
      expect(a.source.version.length).toBeGreaterThan(0);
      expect(a.licence.name.length).toBeGreaterThan(0);
      expect(a.verdict).toMatch(/^approved L[0-9]/);
      expect(a.reviewer.length).toBeGreaterThan(0);
      expect(a.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // 100 percent on the ADR-0010 data allowlist: the L7/L8/L9 entries
      // (CC0 / CC-BY-4.0 / public-domain dedication). The wave-8 rasters
      // (LA-2026-006 ETOPO public domain, LA-2026-007 CCI CC-BY-4.0) brought
      // the register's first L8 row — licensed data per ADR-0010 entry 8.
      expect(/public domain|CC0|CC-BY-4\.0/i.test(a.licence.name + " " + a.verdict)).toBe(true);
    }
    // the two required source classes of the acceptance are present
    const classes = new Set(register.audits.map((a) => a.source.sourceClass));
    expect(classes.has("admin-1")).toBe(true);
    expect(classes.has("coastline")).toBe(true);
  });
});
