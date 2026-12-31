/**
 * @tst-id TC-0446
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-008034
 * @tst-wbs WBS-008034
 * @tst-owner GEO
 * @tst-status active
 *
 * The render-map side of the map tuning parameter file (WBS-008034): the
 * boundary matrix keeps this package off sim-data imports (render-map ->
 * contracts only), so every tuning value enters as a REQUIRED constructor
 * option — and this suite proves the committed data/geo/map-config.json
 * actually drives the modules:
 *
 *  - the committed tile-cache cap evicts exactly at the cap (2049 puts ->
 *    2048 entries, 1 capacity eviction, the LRU key gone);
 *  - the committed symbol ceiling refuses the 2001st symbol and accepts
 *    exactly the ceiling;
 *  - the committed z band accepts its own bounds (0 and 23) and refuses
 *    one past the top;
 *  - a MISCONFIGURED registry (inverted band) refuses every operation
 *    with the typed RM-LAYER-BAD-CONFIG refusal and renders nothing —
 *    the refused-cache pattern;
 *  - the committed GEO.013 picking tolerances (12 px dynamic, 8 px city)
 *    catch at 11.9 px, miss at 12.1 px and include the exact boundary;
 *  - the census: every render-map tuning parameter the config carries
 *    (six, across tileCache/picking/layerRegistry) is exercised by this
 *    suite — the wiring is total, no parameter is a dead letter.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createTileCache,
  createLayerRegistry,
  pick,
  type SymbolSpec,
  type LayerSpec,
  type PickingWorld,
  type TileCacheKey,
} from "../src/index.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const DOC_PATH = join(REPO_ROOT, "data", "geo", "map-config.json");

interface ConfigParameter { value: number; unit: string }
interface CommittedConfig {
  tileCache: { maxEntries: ConfigParameter };
  picking: { dynamicSymbolPx: ConfigParameter; citySymbolPx: ConfigParameter };
  layerRegistry: { symbolSetLimit: ConfigParameter; zIndexMin: ConfigParameter; zIndexMax: ConfigParameter };
}

const config = JSON.parse(readFileSync(DOC_PATH, "utf8")) as CommittedConfig;
const MAX_ENTRIES = config.tileCache.maxEntries.value;
const SYMBOL_LIMIT = config.layerRegistry.symbolSetLimit.value;
const Z_MIN = config.layerRegistry.zIndexMin.value;
const Z_MAX = config.layerRegistry.zIndexMax.value;
const DYN_PX = config.picking.dynamicSymbolPx.value;
const CITY_PX = config.picking.citySymbolPx.value;

function registryOptions() {
  return { symbolSetLimit: SYMBOL_LIMIT, zIndexMin: Z_MIN, zIndexMax: Z_MAX };
}

function symbol(id: string): SymbolSpec {
  return { id, at: { lon: 1, lat: 1 }, iconId: "dot", z: 1, sizePx: 8 };
}

function provinceLayer(overrides: Partial<LayerSpec> = {}): LayerSpec {
  return {
    id: "provinces",
    kind: "province-fill",
    features: [{ id: "P-001", geometry: { type: "Polygon", coordinates: [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]] } }],
    zIndex: 5,
    visible: true,
    ...overrides,
  };
}

describe("TC-0446 render-map wiring — the committed map-config drives every tuning option (WBS-008034)", () => {
  it("the committed cache cap drives eviction: 2049 puts -> the cap holds, exactly one capacity eviction", () => {
    const cap = MAX_ENTRIES; // 2048 (proposed)
    const cache = createTileCache<{ n: number }>({ maxEntries: cap });
    const first: TileCacheKey = { tier: 1, x: 0, y: 0 };
    for (let i = 0; i <= cap; i += 1) {
      const result = cache.put({ tier: 1, x: i, y: 0 }, { n: i }, ["P-001"]);
      expect(result.ok).toBe(true);
    }
    const stats = cache.stats();
    expect(stats.entries).toBe(cap);
    expect(stats.puts).toBe(cap + 1);
    expect(stats.capacityEvictions).toBe(1);
    expect(cache.get(first).hit).toBe(false); // the LRU key was the one evicted
    expect(cache.get({ tier: 1, x: cap, y: 0 }).hit).toBe(true); // the newest survived
  });

  it("the committed symbol ceiling refuses the limit+1 symbol set and accepts exactly the ceiling", () => {
    const registry = createLayerRegistry(registryOptions());
    registry.registerLayer({ id: "armies", kind: "dynamic-symbol", features: [{ id: "F-0", geometry: { type: "Point", coordinates: [1, 1] } }], zIndex: 10, visible: true });
    const atLimit: SymbolSpec[] = [];
    for (let i = 0; i < SYMBOL_LIMIT; i += 1) atLimit.push(symbol(`A-${i}`));
    expect(registry.setSymbols("armies", atLimit)).toEqual({ ok: true, count: SYMBOL_LIMIT });
    const overLimit = [...atLimit, symbol("A-overflow")];
    const refused = registry.setSymbols("armies", overLimit);
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.error.code).toBe("RM-LAYER-SYMBOL-LIMIT");
  });

  it("the committed z band accepts its own bounds and refuses one past the top", () => {
    const registry = createLayerRegistry(registryOptions());
    expect(registry.registerLayer(provinceLayer({ zIndex: Z_MIN })).ok).toBe(true);
    expect(registry.registerLayer(provinceLayer({ zIndex: Z_MAX })).ok).toBe(true);
    const refused = registry.registerLayer(provinceLayer({ zIndex: Z_MAX + 1 }));
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.error.code).toBe("RM-LAYER-BAD-Z-INDEX");
  });

  it("a misconfigured registry (inverted z band) refuses every operation with the typed RM-LAYER-BAD-CONFIG refusal", () => {
    const registry = createLayerRegistry({ symbolSetLimit: SYMBOL_LIMIT, zIndexMin: Z_MAX, zIndexMax: Z_MIN });
    const registered = registry.registerLayer(provinceLayer());
    expect(registered.ok).toBe(false);
    expect(registered.ok === false && registered.error.code).toBe("RM-LAYER-BAD-CONFIG");
    const colours = registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    expect(colours.ok).toBe(false);
    expect(colours.ok === false && colours.error.code).toBe("RM-LAYER-BAD-CONFIG");
    const symbols = registry.setSymbols("armies", [symbol("A-1")]);
    expect(symbols.ok).toBe(false);
    expect(symbols.ok === false && symbols.error.code).toBe("RM-LAYER-BAD-CONFIG");
    const unregistered = registry.unregisterLayer("provinces");
    expect(unregistered.ok).toBe(false);
    expect(unregistered.ok === false && unregistered.error.code).toBe("RM-LAYER-BAD-CONFIG");
    const queried = registry.queryLayer("provinces");
    expect(queried.ok).toBe(false);
    expect(queried.ok === false && queried.error.code).toBe("RM-LAYER-BAD-CONFIG");
    expect(registry.getSnapshot()).toEqual({ layers: [] });
    expect(registry.stats()).toEqual({
      layers: 0, features: 0, symbolLayers: 0, symbols: 0, colorAssignments: 0,
    });
  });

  it("the committed GEO.013 picking tolerances: catch at 11.9 px, miss at 12.1, include the exact 12", () => {
    const world: PickingWorld = {
      dynamicSymbols: [{ id: "D-1", at: { x: 100, y: 100 }, visible: true }],
      citySymbols: [{ id: "C-1", at: { x: 105, y: 100 }, visible: true }],
      provinces: [],
    };
    const tolerances = { symbolPx: DYN_PX, cityPx: CITY_PX };
    // 11.9 px from the dynamic symbol — inside the 12 px tier-1 tolerance
    const near = pick({ at: { x: 100 + 11.9, y: 100 }, tolerancesPx: tolerances }, world);
    expect(near).toMatchObject({ kind: "symbol", id: "D-1" });
    // exactly 12 px — inclusive boundary
    const edge = pick({ at: { x: 100 + 12, y: 100 }, tolerancesPx: tolerances }, world);
    expect(edge).toMatchObject({ kind: "symbol", id: "D-1" });
    // 12.1 px from the dynamic symbol — outside tier 1; the city at 7.1 px wins tier 2
    const far = pick({ at: { x: 100 + 12.1, y: 100 }, tolerancesPx: tolerances }, world);
    expect(far).toMatchObject({ kind: "city", id: "C-1" });
  });

  it("the census: the config carries exactly the six render-map parameters this suite exercises", () => {
    expect(Object.keys(config.tileCache)).toEqual(["maxEntries"]);
    expect(Object.keys(config.picking)).toEqual(["dynamicSymbolPx", "citySymbolPx"]);
    expect(Object.keys(config.layerRegistry)).toEqual(["symbolSetLimit", "zIndexMin", "zIndexMax"]);
    // each of the six drove an assertion above — the wiring is total
    expect(Number.isInteger(MAX_ENTRIES) && MAX_ENTRIES >= 1).toBe(true);
    expect(SYMBOL_LIMIT).toBeGreaterThan(0);
    expect(Z_MIN).toBeLessThanOrEqual(Z_MAX);
    expect(DYN_PX).toBeGreaterThanOrEqual(0);
    expect(CITY_PX).toBeGreaterThanOrEqual(0);
  });
});
