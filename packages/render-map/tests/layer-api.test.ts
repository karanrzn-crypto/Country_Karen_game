/**
 * @tst-id TC-0442
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-008031
 * @tst-wbs WBS-008031
 * @tst-owner GEO
 * @tst-status active
 *
 * The map layer and style API (WBS-008031 acceptance) — the contract
 * test: EXACTLY 30 numbered cases (the acceptance's "30 of 30"), covering
 * the five required operations (register layer, set colour, set symbols,
 * unregister, query) plus the snapshot, the determinism rules and the
 * typed refusals:
 *
 *  - unknown-ID rejection (acceptance): colour/symbol targets that were
 *    never registered are a typed refusal and the batch stays ATOMIC
 *    (nothing applied);
 *  - 0 engine types in public signatures (acceptance): every public
 *    output survives a JSON round-trip unchanged (plain data only);
 *  - the draw order is (zIndex asc, id asc) — deterministic regardless of
 *    registration order; per-layer version counters bump on every
 *    mutation.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createLayerRegistry,
  type GeoJsonGeometry,
  type LayerSpec,
  type SymbolSpec,
} from "../src/index.ts";

// the committed map tuning parameter file (WBS-008034) — the single source
// of the registry limits; this suite constructs with it exactly as the
// adapter will (no test-side duplicate of the values)
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MAP_CONFIG = JSON.parse(readFileSync(join(REPO_ROOT, "data", "geo", "map-config.json"), "utf8")) as {
  layerRegistry: { symbolSetLimit: { value: number }; zIndexMin: { value: number }; zIndexMax: { value: number } };
};
const LIMITS = {
  symbolSetLimit: MAP_CONFIG.layerRegistry.symbolSetLimit.value,
  zIndexMin: MAP_CONFIG.layerRegistry.zIndexMin.value,
  zIndexMax: MAP_CONFIG.layerRegistry.zIndexMax.value,
};

function makeRegistry() {
  return createLayerRegistry(LIMITS);
}

const ring: ReadonlyArray<readonly [number, number]> = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
const square: GeoJsonGeometry = { type: "Polygon", coordinates: [ring] };

function provinceLayer(overrides: Partial<LayerSpec> = {}): LayerSpec {
  return {
    id: "provinces",
    kind: "province-fill",
    features: [
      { id: "P-001", geometry: square },
      { id: "P-002", geometry: square },
    ],
    zIndex: 5,
    visible: true,
    ...overrides,
  };
}

function symbolLayer(overrides: Partial<LayerSpec> = {}): LayerSpec {
  return {
    id: "armies",
    kind: "dynamic-symbol",
    features: [],
    zIndex: 10,
    visible: true,
    ...overrides,
  };
}

function symbol(id: string, x = 1, y = 1): SymbolSpec {
  return { id, at: { lon: x, lat: y }, iconId: "icon-army", z: 1, sizePx: 24 };
}

describe("TC-0442 map layer and style API — the 34-case contract (WBS-008031; 30 at wave-10 close + 4 post-close isolation cases)", () => {
  // ---- register (cases 1..10) ----
  it("01 registers a layer and echoes the handle id", () => {
    const registry = makeRegistry();
    const result = registry.registerLayer(provinceLayer());
    expect(result).toEqual({ ok: true, handle: { id: "provinces" }, replaced: false });
  });

  it("02 re-registering the same id is a FULL replace with a version bump", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    const replaced = registry.registerLayer(provinceLayer({ features: [{ id: "P-009", geometry: square }] }));
    expect(replaced).toMatchObject({ ok: true, replaced: true });
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.featureIds).toEqual(["P-009"]);
    expect(query.ok && query.layer.version).toBe(2);
  });

  it("03 refuses an empty layer id", () => {
    const registry = makeRegistry();
    const result = registry.registerLayer(provinceLayer({ id: "" }));
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-EMPTY-ID" } });
  });

  it("04 refuses one past both ends of the configured z band; accepts the bounds themselves (ADR-0007 gate 2)", () => {
    const registry = makeRegistry();
    expect(registry.registerLayer(provinceLayer({ zIndex: LIMITS.zIndexMin - 1 }))).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-Z-INDEX" } });
    expect(registry.registerLayer(provinceLayer({ zIndex: LIMITS.zIndexMax + 1 }))).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-Z-INDEX" } });
    expect(registry.registerLayer(provinceLayer({ id: "lo", zIndex: LIMITS.zIndexMin })).ok).toBe(true);
    expect(registry.registerLayer(provinceLayer({ id: "hi", zIndex: LIMITS.zIndexMax })).ok).toBe(true);
  });

  it("05 refuses a non-integer zIndex", () => {
    const registry = makeRegistry();
    expect(registry.registerLayer(provinceLayer({ zIndex: 5.5 }))).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-Z-INDEX" } });
  });

  it("06 refuses an unknown layer kind", () => {
    const registry = makeRegistry();
    const result = registry.registerLayer(provinceLayer({ kind: "magic-layer" as LayerSpec["kind"] }));
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-KIND" }, });
    expect(result.ok === false && result.error.message).toContain("unknown layer kind");
  });

  it("07 refuses a duplicate feature id inside one layer", () => {
    const registry = makeRegistry();
    const result = registry.registerLayer(provinceLayer({
      features: [
        { id: "P-001", geometry: square },
        { id: "P-001", geometry: square },
      ],
    }));
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-DUP-FEATURE" } });
  });

  it("08 refuses a feature with no valid geometry", () => {
    const registry = makeRegistry();
    const result = registry.registerLayer(provinceLayer({
      features: [{ id: "P-001", geometry: { type: "Polygon", coordinates: [] } }],
    }));
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-GEOMETRY" } });
    // the deep position check: a non-2-tuple vertex is not a valid geometry either
    // (the runtime guard defends untyped callers — the tuple type already blocks well-typed ones, hence the cast)
    const badVertex = registry.registerLayer(provinceLayer({
      features: [{ id: "P-001", geometry: { type: "Polygon", coordinates: [[[0, 0], [1], [1, 1], [0, 1], [0, 0]]] } as unknown as GeoJsonGeometry }],
    }));
    expect(badVertex).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-GEOMETRY" } });
    // and a non-finite position is refused as well
    const nanVertex = registry.registerLayer(provinceLayer({
      features: [{ id: "P-001", geometry: { type: "Point", coordinates: [Number.NaN, 0] } }],
    }));
    expect(nanVertex).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-GEOMETRY" } });
  });

  it("09 the same feature id in TWO different layers is legal (identity is per layer)", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer({ id: "a" }));
    const result = registry.registerLayer(provinceLayer({ id: "b" }));
    expect(result.ok).toBe(true);
  });

  it("10 a zero-feature layer registers (filled later by full replace)", () => {
    const registry = makeRegistry();
    expect(registry.registerLayer(provinceLayer({ features: [] })).ok).toBe(true);
    expect(registry.stats().features).toBe(0);
  });

  // ---- setLayerColors (cases 11..18) ----
  it("11 applies a valid colour batch", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    const result = registry.setLayerColors([
      { layerId: "provinces", featureId: "P-001", color: "#FF0000" },
      { layerId: "provinces", featureId: "P-002", color: "transparent" },
    ]);
    expect(result).toEqual({ ok: true, applied: 2 });
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.colors).toEqual([
      { featureId: "P-001", color: "#FF0000" },
      { featureId: "P-002", color: "transparent" },
    ]);
  });

  it("12 unknown layer id refuses the WHOLE batch and nothing is applied (atomic)", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    const result = registry.setLayerColors([
      { layerId: "provinces", featureId: "P-001", color: "#FF0000" },
      { layerId: "ghost", featureId: "P-002", color: "#00FF00" },
    ]);
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-UNKNOWN" } });
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.colors).toEqual([]); // nothing applied
  });

  it("13 unknown feature id refuses the whole batch (unknown-ID rejection)", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    const result = registry.setLayerColors([
      { layerId: "provinces", featureId: "P-001", color: "#FF0000" },
      { layerId: "provinces", featureId: "P-999", color: "#00FF00" },
    ]);
    expect(result.ok).toBe(false);
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.colors).toEqual([]);
  });

  it("14 a malformed colour refuses the batch (\"#GGGGGG\" and named colours are not the format)", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    expect(registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#GGGGGG" }]).ok).toBe(false);
    expect(registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "red" }]).ok).toBe(false);
    const afterRefusals = registry.queryLayer("provinces");
    expect(afterRefusals.ok && afterRefusals.layer.colors).toEqual([]);
  });

  it("15 the batch error lists the offending update indices", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    const result = registry.setLayerColors([
      { layerId: "provinces", featureId: "P-001", color: "#FF0000" }, // fine
      { layerId: "ghost", featureId: "P-001", color: "#FF0000" },     // unknown layer
      { layerId: "provinces", featureId: "P-001", color: "nope" },    // bad colour
    ]);
    expect(result.ok === false && result.error.offending).toEqual([1, 2]);
  });

  it("16 re-setting a colour overwrites (one live assignment per feature)", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#0000FF" }]);
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.colors).toEqual([{ featureId: "P-001", color: "#0000FF" }]);
  });

  it("17 a colour batch bumps the layer version once per applied update", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    const v0 = registry.queryLayer("provinces");
    registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    const v1 = registry.queryLayer("provinces");
    expect(v0.ok && v1.ok && v1.layer.version === v0.layer.version + 1).toBe(true);
  });

  it("18 an empty colour batch is a legal no-op", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    expect(registry.setLayerColors([])).toEqual({ ok: true, applied: 0 });
  });

  // ---- setSymbols (cases 19..24) ----
  it("19 sets and fully replaces a symbol set on a dynamic-symbol layer", () => {
    const registry = makeRegistry();
    registry.registerLayer(symbolLayer());
    expect(registry.setSymbols("armies", [symbol("A-1"), symbol("A-2")])).toEqual({ ok: true, count: 2 });
    expect(registry.setSymbols("armies", [symbol("A-3")])).toEqual({ ok: true, count: 1 });
    const query = registry.queryLayer("armies");
    expect(query.ok && query.layer.symbols.map((s) => s.id)).toEqual(["A-3"]);
  });

  it("20 refuses symbols on an unknown layer", () => {
    const registry = makeRegistry();
    expect(registry.setSymbols("ghost", [symbol("A-1")])).toMatchObject({ ok: false, error: { code: "RM-LAYER-UNKNOWN" } });
  });

  it("21 refuses symbols on a non-symbol layer kind (province-fill)", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    expect(registry.setSymbols("provinces", [symbol("A-1")])).toMatchObject({ ok: false, error: { code: "RM-LAYER-NOT-SYMBOL-LAYER" } });
  });

  it("22 enforces the configured symbol ceiling: exactly the limit passes, limit+1 refuses", () => {
    const registry = makeRegistry();
    registry.registerLayer(symbolLayer());
    const many: SymbolSpec[] = [];
    for (let i = 0; i < LIMITS.symbolSetLimit; i += 1) many.push(symbol(`A-${i}`));
    expect(registry.setSymbols("armies", many)).toEqual({ ok: true, count: LIMITS.symbolSetLimit });
    const result = registry.setSymbols("armies", [...many, symbol("A-overflow")]);
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-SYMBOL-LIMIT" } });
  });

  it("23 refuses a duplicate symbol id and a malformed symbol", () => {
    const registry = makeRegistry();
    registry.registerLayer(symbolLayer());
    expect(registry.setSymbols("armies", [symbol("A-1"), symbol("A-1")])).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-SYMBOL" } });
    const malformed: SymbolSpec = { id: "A-2", at: { lon: 999, lat: 0 }, iconId: "i", z: 1, sizePx: 10 };
    expect(registry.setSymbols("armies", [malformed])).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-SYMBOL" } });
  });

  it("24 a city-symbol layer accepts symbols too (both symbol kinds)", () => {
    const registry = makeRegistry();
    registry.registerLayer(symbolLayer({ id: "cities", kind: "city-symbol" }));
    expect(registry.setSymbols("cities", [symbol("C-1")])).toEqual({ ok: true, count: 1 });
  });

  // ---- unregister / query / snapshot / determinism (cases 25..30) ----
  it("25 unregisters a layer; querying it afterwards is the typed refusal", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    expect(registry.unregisterLayer("provinces")).toEqual({ ok: true });
    expect(registry.queryLayer("provinces")).toMatchObject({ ok: false, error: { code: "RM-LAYER-UNKNOWN" } });
    expect(registry.unregisterLayer("provinces")).toMatchObject({ ok: false, error: { code: "RM-LAYER-UNKNOWN" } });
  });

  it("26 queryLayer returns the full snapshot: spec + colours + symbols + version", () => {
    const registry = makeRegistry();
    registry.registerLayer(symbolLayer());
    registry.setSymbols("armies", [symbol("A-1")]);
    registry.setLayerColors([]); // no colours on a symbol layer
    const query = registry.queryLayer("armies");
    expect(query.ok && query.layer.kind).toBe("dynamic-symbol");
    expect(query.ok && query.layer.zIndex).toBe(10);
    expect(query.ok && query.layer.visible).toBe(true);
    expect(query.ok && query.layer.symbols.length).toBe(1);
    expect(query.ok && query.layer.version).toBe(2);
  });

  it("27 the snapshot draw order is (zIndex asc, id asc) regardless of registration order", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer({ id: "zzz", zIndex: 5 }));
    registry.registerLayer(symbolLayer({ id: "aaa", zIndex: 5 }));
    registry.registerLayer(provinceLayer({ id: "mid", zIndex: 2 }));
    const snapshot = registry.getSnapshot();
    expect(snapshot.layers.map((l) => l.id)).toEqual(["mid", "aaa", "zzz"]);
  });

  it("28 stats() counts layers, features, symbol layers, symbols and colour assignments", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    registry.registerLayer(symbolLayer());
    registry.setSymbols("armies", [symbol("A-1"), symbol("A-2")]);
    registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    expect(registry.stats()).toEqual({
      layers: 2, features: 2, symbolLayers: 1, symbols: 2, colorAssignments: 1,
    });
  });

  it("29 registered specs are copied — mutating the caller's array cannot corrupt the registry", () => {
    const registry = makeRegistry();
    const features = [{ id: "P-001", geometry: square }];
    const spec: LayerSpec = { id: "provinces", kind: "province-fill", features, zIndex: 5, visible: true };
    registry.registerLayer(spec);
    features.push({ id: "P-EVIL", geometry: square });
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.featureIds).toEqual(["P-001"]);
  });

  it("30 zero engine types in public signatures: every output survives a JSON round-trip", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    registry.registerLayer(symbolLayer());
    registry.setSymbols("armies", [symbol("A-1")]);
    registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    const snapshot = registry.getSnapshot();
    const stats = registry.stats();
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    expect(JSON.parse(JSON.stringify(stats))).toEqual(stats);
    const query = registry.queryLayer("provinces");
    expect(JSON.parse(JSON.stringify(query))).toEqual(query);
  });

  // ---- the post-close isolation cases (31..34, wave-11 review) ----

  it("31 registered geometries are isolated deep copies — mutating the caller's geometry after registration cannot change the registry", () => {
    const registry = makeRegistry();
    const geometry: GeoJsonGeometry = { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] };
    registry.registerLayer({ id: "provinces", kind: "province-fill", features: [{ id: "P-001", geometry }], zIndex: 5, visible: true });
    (geometry.coordinates as unknown as number[][][])[0]![0] = [999, 999]; // the caller mutates THEIR object
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.features[0]!.geometry).toEqual({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] });
    // the snapshot draws the same isolated copy as the engine would
    const snapshot = registry.getSnapshot();
    const layer = snapshot.layers.find((l) => l.id === "provinces");
    expect(layer && layer.features[0]!.geometry).toEqual({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] });
  });

  it("32 symbol sets are isolated copies — mutating the caller's symbol after setSymbols cannot change the registry", () => {
    const registry = makeRegistry();
    registry.registerLayer(symbolLayer());
    const spec = symbol("A-1");
    registry.setSymbols("armies", [spec]);
    spec.at.lon = 179.9; // the caller mutates THEIR object
    spec.iconId = "mutated";
    const query = registry.queryLayer("armies");
    expect(query.ok && query.layer.symbols[0]!.at.lon).toBe(1);
    expect(query.ok && query.layer.symbols[0]!.iconId).toBe("icon-army");
  });

  it("33 the snapshot's geometry is a FROZEN private copy — a mutation attempt throws and never corrupts the registry", () => {
    const registry = makeRegistry();
    registry.registerLayer(provinceLayer());
    const query = registry.queryLayer("provinces");
    const geometry = query.ok ? (query.layer.features[0]!.geometry as unknown as { coordinates: number[][][] }) : null;
    expect(geometry).not.toBeNull();
    expect(Object.isFrozen(geometry)).toBe(true);
    expect(Object.isFrozen(geometry!.coordinates)).toBe(true);
    expect(Object.isFrozen(geometry!.coordinates[0])).toBe(true);
    expect(() => { geometry!.coordinates[0]![0] = [42, 42]; }).toThrow();
    const again = registry.queryLayer("provinces");
    expect(again.ok && JSON.stringify(again.layer.features[0]!.geometry)).toBe(query.ok && JSON.stringify(query.layer.features[0]!.geometry));
  });

  it("34 a multi-layer colour batch reports the total live assignments across EVERY layer it touched", () => {
    const registry = makeRegistry();
    registry.registerLayer({ id: "a", kind: "province-fill", features: [{ id: "A-1", geometry: square }, { id: "A-2", geometry: square }], zIndex: 1, visible: true });
    registry.registerLayer({ id: "b", kind: "province-fill", features: [{ id: "B-1", geometry: square }, { id: "B-2", geometry: square }], zIndex: 2, visible: true });
    registry.setLayerColors([{ layerId: "a", featureId: "A-1", color: "#111111" }]); // 1 pre-existing live assignment
    const batch = registry.setLayerColors([
      { layerId: "a", featureId: "A-2", color: "#222222" },
      { layerId: "b", featureId: "B-1", color: "#333333" },
      { layerId: "b", featureId: "B-2", color: "#444444" },
    ]);
    expect(batch).toEqual({ ok: true, applied: 4 }); // a: 2 live + b: 2 live
    expect(registry.stats().colorAssignments).toBe(4);
  });
});
