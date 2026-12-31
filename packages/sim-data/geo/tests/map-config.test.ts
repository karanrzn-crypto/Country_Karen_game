/**
 * @tst-id TC-0445
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008034
 * @tst-wbs WBS-008034
 * @tst-owner GEO
 * @tst-status active
 *
 * The map tuning parameter file (WBS-008034 acceptance):
 *
 *  - the committed data/geo/map-config.json is the EXACT serialization of
 *    the frozen MAP_CONFIG TS constant (JSON.stringify(constant, null, 1)
 *    + "\n", byte-equal) and the artifact is manifest-pinned (sha256 +
 *    bytes + the parameter census) in data/geo/manifest.json;
 *  - the schema check passes 100% on the committed file: every parameter
 *    carries a finite value and a canonical unit, and the census counts
 *    exactly the 16 tuning parameters of the six families;
 *  - the validator fails EVERY seeded mutation: wrong type stamp, a
 *    policy key, non-ascending zoom thresholds, non-positive tolerance,
 *    non-positive spacing, a fractional cache cap, a negative picking
 *    tolerance, a zero symbol ceiling, an inverted z band, a lost unit, a
 *    non-number value;
 *  - the consumers DERIVE, never declare: lod.ts and candidate-grid.ts
 *    re-export the config values (zoom domain, class boundaries, tier
 *    tolerances, lattice spacing) — locked value-for-value;
 *  - THE PARAMETER AUDIT ([DA]): zero tuning values hard-coded in
 *    consumer source — the literals exist in map-config.ts and nowhere
 *    else; the render-map modules take their values as REQUIRED options
 *    (no defaults to drift);
 *  - determinism: the serialization is byte-stable across runs and the
 *    validator is pure on cloned documents.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MAP_CONFIG,
  validateMapConfig,
  LOD_ZOOM_MIN,
  LOD_ZOOM_MAX,
  LOD_ZOOM_CLASS_BOUNDARIES,
  LOD_TIER_TOLERANCES_KM,
  CANDIDATE_GRID_SPACING_KM,
  type MapConfig,
} from "../src/index.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const DOC_PATH = join(REPO_ROOT, "data", "geo", "map-config.json");
const MANIFEST_PATH = join(REPO_ROOT, "data", "geo", "manifest.json");
const GEO_SRC = join(REPO_ROOT, "packages", "sim-data", "geo", "src");
const RM_SRC = join(REPO_ROOT, "packages", "render-map", "src");
const RM_CACHE = join(REPO_ROOT, "packages", "render-map", "cache");

function cloneConfig(): MapConfig {
  return JSON.parse(JSON.stringify(MAP_CONFIG)) as MapConfig;
}

describe("TC-0445 map tuning parameter file — the single source of every GEO tuning value (WBS-008034)", () => {
  it("the committed JSON is the exact serialization of the frozen TS constant (byte-equal)", () => {
    const committed = readFileSync(DOC_PATH, "utf8");
    const fromConstant = JSON.stringify(MAP_CONFIG, null, 1) + "\n";
    expect(committed).toBe(fromConstant);
    // determinism: the serialization is byte-stable across repeated runs
    expect(JSON.stringify(MAP_CONFIG, null, 1) + "\n").toBe(fromConstant);
  });

  it("the artifact is manifest-pinned: sha256 + bytes + the parameter census match the file on disk", () => {
    const raw = readFileSync(DOC_PATH);
    const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as {
      outputs: Record<string, { sha256: string; bytes: number; parameters?: number }>;
    };
    const pin = manifest.outputs["map-config.json"];
    expect(pin).toBeDefined();
    expect(pin!.sha256).toBe(createHash("sha256").update(raw).digest("hex"));
    expect(pin!.bytes).toBe(raw.byteLength);
    expect(pin!.parameters).toBe(validateMapConfig(MAP_CONFIG).parameterCount);
  });

  it("the schema check passes 100% on the committed file: the census counts exactly the 16 parameters", () => {
    const committed = JSON.parse(readFileSync(DOC_PATH, "utf8"));
    const report = validateMapConfig(committed);
    expect(report.pass).toBe(true);
    expect(report.issues).toEqual([]);
    expect(report.parameterCount).toBe(16);
    expect(validateMapConfig(MAP_CONFIG).pass).toBe(true);
    expect(validateMapConfig(MAP_CONFIG).parameterCount).toBe(16);
    // the six families are all present with their canonical keys
    const record = committed as MapConfig;
    expect(Object.keys(record)).toEqual([
      "type", "zoom", "simplification", "candidateGrid", "tileCache", "picking", "layerRegistry",
    ]);
  });

  it("the validator fails every seeded mutation and names the failing check", () => {
    // mutation 1: wrong type stamp
    const m1 = cloneConfig();
    (m1 as unknown as { type: string }).type = "farmandeh/geo-map-config@2";
    expect(validateMapConfig(m1).issues.some((i) => i.check === "type")).toBe(true);

    // mutation 2: a policy key sneaks in (the config is numbers only)
    const m2 = cloneConfig();
    (m2 as unknown as Record<string, unknown>)["renderStyle"] = { theme: "dark" };
    expect(validateMapConfig(m2).issues.some((i) => i.check === "no-policy")).toBe(true);

    // mutation 3: the zoom thresholds stop being strictly ascending
    const m3 = cloneConfig();
    m3.zoom.classBoundaries.regionalMaxExclusive.value = 4;
    expect(validateMapConfig(m3).issues.some((i) => i.check === "zoom-band")).toBe(true);

    // mutation 4: a tier tolerance collapses to zero
    const m4 = cloneConfig();
    m4.simplification.toleranceKm.city.value = 0;
    expect(validateMapConfig(m4).issues.some((i) => i.check === "tolerance-positive")).toBe(true);

    // mutation 5: the lattice spacing goes negative
    const m5 = cloneConfig();
    m5.candidateGrid.spacingKm.value = -1;
    expect(validateMapConfig(m5).issues.some((i) => i.check === "spacing-positive")).toBe(true);

    // mutation 6: the cache cap becomes fractional
    const m6 = cloneConfig();
    m6.tileCache.maxEntries.value = 2.5;
    expect(validateMapConfig(m6).issues.some((i) => i.check === "cache-cap")).toBe(true);

    // mutation 7: a picking tolerance goes negative
    const m7 = cloneConfig();
    m7.picking.dynamicSymbolPx.value = -3;
    expect(validateMapConfig(m7).issues.some((i) => i.check === "picking-tolerance")).toBe(true);

    // mutation 8: the symbol ceiling drops to zero
    const m8 = cloneConfig();
    m8.layerRegistry.symbolSetLimit.value = 0;
    expect(validateMapConfig(m8).issues.some((i) => i.check === "symbol-limit")).toBe(true);

    // mutation 9: the z band inverts
    const m9 = cloneConfig();
    m9.layerRegistry.zIndexMin.value = 24;
    expect(validateMapConfig(m9).issues.some((i) => i.check === "z-band")).toBe(true);

    // mutation 10: a parameter loses its unit
    const m10 = cloneConfig();
    (m10.tileCache.maxEntries as unknown as Record<string, unknown>).unit = "bytes";
    expect(validateMapConfig(m10).issues.some((i) => i.check === "parameter-unit")).toBe(true);

    // mutation 11: a value stops being a number
    const m11 = cloneConfig();
    (m11.zoom.max as unknown as Record<string, unknown>).value = "22";
    expect(validateMapConfig(m11).issues.some((i) => i.check === "parameter-value")).toBe(true);

    // every mutation fails the schema check overall
    for (const m of [m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11]) {
      expect(validateMapConfig(m).pass).toBe(false);
    }
  });

  it("the consumers DERIVE the values: lod + candidate-grid re-export the config value-for-value", () => {
    expect(LOD_ZOOM_MIN).toBe(MAP_CONFIG.zoom.min.value);
    expect(LOD_ZOOM_MAX).toBe(MAP_CONFIG.zoom.max.value);
    expect(LOD_ZOOM_CLASS_BOUNDARIES.worldMaxExclusive).toBe(MAP_CONFIG.zoom.classBoundaries.worldMaxExclusive.value);
    expect(LOD_ZOOM_CLASS_BOUNDARIES.regionalMaxExclusive).toBe(MAP_CONFIG.zoom.classBoundaries.regionalMaxExclusive.value);
    expect(LOD_ZOOM_CLASS_BOUNDARIES.provinceMaxExclusive).toBe(MAP_CONFIG.zoom.classBoundaries.provinceMaxExclusive.value);
    expect(LOD_TIER_TOLERANCES_KM.world).toBe(MAP_CONFIG.simplification.toleranceKm.world.value);
    expect(LOD_TIER_TOLERANCES_KM.regional).toBe(MAP_CONFIG.simplification.toleranceKm.regional.value);
    expect(LOD_TIER_TOLERANCES_KM.province).toBe(MAP_CONFIG.simplification.toleranceKm.province.value);
    expect(LOD_TIER_TOLERANCES_KM.city).toBe(MAP_CONFIG.simplification.toleranceKm.city.value);
    expect(CANDIDATE_GRID_SPACING_KM).toBe(MAP_CONFIG.candidateGrid.spacingKm.value);
  });

  it("THE PARAMETER AUDIT: zero tuning values hard-coded in consumer source — the literals live in map-config.ts alone", () => {
    const configSrc = readFileSync(join(GEO_SRC, "map-config.ts"), "utf8");
    const lodSrc = readFileSync(join(GEO_SRC, "lod.ts"), "utf8");
    const gridSrc = readFileSync(join(GEO_SRC, "candidate-grid.ts"), "utf8");
    const tileSrc = readFileSync(join(RM_CACHE, "tile-cache.ts"), "utf8");
    const layerSrc = readFileSync(join(RM_SRC, "layer-api.ts"), "utf8");
    const pickSrc = readFileSync(join(RM_SRC, "picking.ts"), "utf8");

    // positive control: every proposed value is declared in the config table
    expect(configSrc).toContain("{ value: 22, unit: \"zoom-level\" }");
    expect(configSrc).toContain("{ value: 5, unit: \"zoom-level\" }");
    expect(configSrc).toContain("{ value: 8, unit: \"zoom-level\" }");
    expect(configSrc).toContain("{ value: 11, unit: \"zoom-level\" }");
    expect(configSrc).toContain("{ value: 10, unit: \"km\" }");
    expect(configSrc).toContain("{ value: 0.5, unit: \"km\" }");
    expect(configSrc).toContain("{ value: 2048, unit: \"entries\" }");
    expect(configSrc).toContain("{ value: 12, unit: \"px\" }");
    expect(configSrc).toContain("{ value: 2000, unit: \"symbols\" }");
    expect(configSrc).toContain("{ value: 23, unit: \"z-band\" }");

    // the geo consumers derive from MAP_CONFIG — no literal declarations left
    expect(lodSrc).toContain("MAP_CONFIG");
    expect(lodSrc).not.toMatch(/worldMaxExclusive:\s*5\b/);
    expect(lodSrc).not.toMatch(/regionalMaxExclusive:\s*8\b/);
    expect(lodSrc).not.toMatch(/provinceMaxExclusive:\s*11\b/);
    expect(lodSrc).not.toMatch(/LOD_ZOOM_MAX\s*=\s*\d/);
    expect(gridSrc).toContain("MAP_CONFIG");
    expect(gridSrc).not.toMatch(/CANDIDATE_GRID_SPACING_KM\s*=\s*\d/);

    // the render-map modules take REQUIRED options — no defaults, no literals
    expect(tileSrc).not.toContain("2048");
    expect(tileSrc).toMatch(/maxEntries:\s*number/);
    expect(tileSrc).not.toMatch(/maxEntries\??:\s*number\s*=/);
    expect(layerSrc).not.toMatch(/\b2000\b/);
    expect(layerSrc).not.toMatch(/\b2048\b/);
    expect(layerSrc).not.toMatch(/zIndex(Min|Max)\s*[=:]\s*\d/);
    expect(layerSrc).toMatch(/symbolSetLimit:\s*number/);
    expect(pickSrc).not.toMatch(/symbolPx\s*=\s*\d/);
    expect(pickSrc).not.toMatch(/cityPx\s*=\s*\d/);
  });

  it("the validator is pure: a deep clone of the constant validates identically and the constant is never mutated", () => {
    const before = JSON.stringify(MAP_CONFIG);
    const clone = JSON.parse(before) as MapConfig;
    clone.zoom.classBoundaries.worldMaxExclusive.value = 99;
    expect(validateMapConfig(clone).pass).toBe(false);
    expect(JSON.stringify(MAP_CONFIG)).toBe(before); // the frozen constant is untouched
    expect(validateMapConfig(MAP_CONFIG).pass).toBe(true);
  });
});
