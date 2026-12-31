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
import {
  createLayerRegistry,
  SYMBOL_SET_LIMIT,
  type GeoJsonGeometry,
  type LayerSpec,
  type SymbolSpec,
} from "../src/index.ts";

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

describe("TC-0442 map layer and style API — the 30-case contract (WBS-008031)", () => {
  // ---- register (cases 1..10) ----
  it("01 registers a layer and echoes the handle id", () => {
    const registry = createLayerRegistry();
    const result = registry.registerLayer(provinceLayer());
    expect(result).toEqual({ ok: true, handle: { id: "provinces" }, replaced: false });
  });

  it("02 re-registering the same id is a FULL replace with a version bump", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer());
    const replaced = registry.registerLayer(provinceLayer({ features: [{ id: "P-009", geometry: square }] }));
    expect(replaced).toMatchObject({ ok: true, replaced: true });
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.featureIds).toEqual(["P-009"]);
    expect(query.ok && query.layer.version).toBe(2);
  });

  it("03 refuses an empty layer id", () => {
    const registry = createLayerRegistry();
    const result = registry.registerLayer(provinceLayer({ id: "" }));
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-EMPTY-ID" } });
  });

  it("04 refuses zIndex -1 and 24; accepts 0 and 23 (ADR-0007 gate 2 band 0..23)", () => {
    const registry = createLayerRegistry();
    expect(registry.registerLayer(provinceLayer({ zIndex: -1 }))).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-Z-INDEX" } });
    expect(registry.registerLayer(provinceLayer({ zIndex: 24 }))).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-Z-INDEX" } });
    expect(registry.registerLayer(provinceLayer({ id: "lo", zIndex: 0 })).ok).toBe(true);
    expect(registry.registerLayer(provinceLayer({ id: "hi", zIndex: 23 })).ok).toBe(true);
  });

  it("05 refuses a non-integer zIndex", () => {
    const registry = createLayerRegistry();
    expect(registry.registerLayer(provinceLayer({ zIndex: 5.5 }))).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-Z-INDEX" } });
  });

  it("06 refuses an unknown layer kind", () => {
    const registry = createLayerRegistry();
    const result = registry.registerLayer(provinceLayer({ kind: "magic-layer" as LayerSpec["kind"] }));
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-EMPTY-ID" }, });
    expect(result.ok === false && result.error.message).toContain("unknown layer kind");
  });

  it("07 refuses a duplicate feature id inside one layer", () => {
    const registry = createLayerRegistry();
    const result = registry.registerLayer(provinceLayer({
      features: [
        { id: "P-001", geometry: square },
        { id: "P-001", geometry: square },
      ],
    }));
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-DUP-FEATURE" } });
  });

  it("08 refuses a feature with no valid geometry", () => {
    const registry = createLayerRegistry();
    const result = registry.registerLayer(provinceLayer({
      features: [{ id: "P-001", geometry: { type: "Polygon", coordinates: [] } }],
    }));
    expect(result.ok).toBe(false);
  });

  it("09 the same feature id in TWO different layers is legal (identity is per layer)", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer({ id: "a" }));
    const result = registry.registerLayer(provinceLayer({ id: "b" }));
    expect(result.ok).toBe(true);
  });

  it("10 a zero-feature layer registers (filled later by full replace)", () => {
    const registry = createLayerRegistry();
    expect(registry.registerLayer(provinceLayer({ features: [] })).ok).toBe(true);
    expect(registry.stats().features).toBe(0);
  });

  // ---- setLayerColors (cases 11..18) ----
  it("11 applies a valid colour batch", () => {
    const registry = createLayerRegistry();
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
    const registry = createLayerRegistry();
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
    const registry = createLayerRegistry();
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
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer());
    expect(registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#GGGGGG" }]).ok).toBe(false);
    expect(registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "red" }]).ok).toBe(false);
    const afterRefusals = registry.queryLayer("provinces");
    expect(afterRefusals.ok && afterRefusals.layer.colors).toEqual([]);
  });

  it("15 the batch error lists the offending update indices", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer());
    const result = registry.setLayerColors([
      { layerId: "provinces", featureId: "P-001", color: "#FF0000" }, // fine
      { layerId: "ghost", featureId: "P-001", color: "#FF0000" },     // unknown layer
      { layerId: "provinces", featureId: "P-001", color: "nope" },    // bad colour
    ]);
    expect(result.ok === false && result.error.offending).toEqual([1, 2]);
  });

  it("16 re-setting a colour overwrites (one live assignment per feature)", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer());
    registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#0000FF" }]);
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.colors).toEqual([{ featureId: "P-001", color: "#0000FF" }]);
  });

  it("17 a colour batch bumps the layer version once per applied update", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer());
    const v0 = registry.queryLayer("provinces");
    registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    const v1 = registry.queryLayer("provinces");
    expect(v0.ok && v1.ok && v1.layer.version === v0.layer.version + 1).toBe(true);
  });

  it("18 an empty colour batch is a legal no-op", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer());
    expect(registry.setLayerColors([])).toEqual({ ok: true, applied: 0 });
  });

  // ---- setSymbols (cases 19..24) ----
  it("19 sets and fully replaces a symbol set on a dynamic-symbol layer", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(symbolLayer());
    expect(registry.setSymbols("armies", [symbol("A-1"), symbol("A-2")])).toEqual({ ok: true, count: 2 });
    expect(registry.setSymbols("armies", [symbol("A-3")])).toEqual({ ok: true, count: 1 });
    const query = registry.queryLayer("armies");
    expect(query.ok && query.layer.symbols.map((s) => s.id)).toEqual(["A-3"]);
  });

  it("20 refuses symbols on an unknown layer", () => {
    const registry = createLayerRegistry();
    expect(registry.setSymbols("ghost", [symbol("A-1")])).toMatchObject({ ok: false, error: { code: "RM-LAYER-UNKNOWN" } });
  });

  it("21 refuses symbols on a non-symbol layer kind (province-fill)", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer());
    expect(registry.setSymbols("provinces", [symbol("A-1")])).toMatchObject({ ok: false, error: { code: "RM-LAYER-NOT-SYMBOL-LAYER" } });
  });

  it("22 enforces the 2,000-symbol ceiling: exactly 2,000 passes, 2,001 refuses", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(symbolLayer());
    const many: SymbolSpec[] = [];
    for (let i = 0; i < SYMBOL_SET_LIMIT; i += 1) many.push(symbol(`A-${i}`));
    expect(registry.setSymbols("armies", many)).toEqual({ ok: true, count: SYMBOL_SET_LIMIT });
    const result = registry.setSymbols("armies", [...many, symbol("A-overflow")]);
    expect(result).toMatchObject({ ok: false, error: { code: "RM-LAYER-SYMBOL-LIMIT" } });
  });

  it("23 refuses a duplicate symbol id and a malformed symbol", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(symbolLayer());
    expect(registry.setSymbols("armies", [symbol("A-1"), symbol("A-1")])).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-SYMBOL" } });
    const malformed: SymbolSpec = { id: "A-2", at: { lon: 999, lat: 0 }, iconId: "i", z: 1, sizePx: 10 };
    expect(registry.setSymbols("armies", [malformed])).toMatchObject({ ok: false, error: { code: "RM-LAYER-BAD-SYMBOL" } });
  });

  it("24 a city-symbol layer accepts symbols too (both symbol kinds)", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(symbolLayer({ id: "cities", kind: "city-symbol" }));
    expect(registry.setSymbols("cities", [symbol("C-1")])).toEqual({ ok: true, count: 1 });
  });

  // ---- unregister / query / snapshot / determinism (cases 25..30) ----
  it("25 unregisters a layer; querying it afterwards is the typed refusal", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer());
    expect(registry.unregisterLayer("provinces")).toEqual({ ok: true });
    expect(registry.queryLayer("provinces")).toMatchObject({ ok: false, error: { code: "RM-LAYER-UNKNOWN" } });
    expect(registry.unregisterLayer("provinces")).toMatchObject({ ok: false, error: { code: "RM-LAYER-UNKNOWN" } });
  });

  it("26 queryLayer returns the full snapshot: spec + colours + symbols + version", () => {
    const registry = createLayerRegistry();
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
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer({ id: "zzz", zIndex: 5 }));
    registry.registerLayer(symbolLayer({ id: "aaa", zIndex: 5 }));
    registry.registerLayer(provinceLayer({ id: "mid", zIndex: 2 }));
    const snapshot = registry.getSnapshot();
    expect(snapshot.layers.map((l) => l.id)).toEqual(["mid", "aaa", "zzz"]);
  });

  it("28 stats() counts layers, features, symbol layers, symbols and colour assignments", () => {
    const registry = createLayerRegistry();
    registry.registerLayer(provinceLayer());
    registry.registerLayer(symbolLayer());
    registry.setSymbols("armies", [symbol("A-1"), symbol("A-2")]);
    registry.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    expect(registry.stats()).toEqual({
      layers: 2, features: 2, symbolLayers: 1, symbols: 2, colorAssignments: 1,
    });
  });

  it("29 registered specs are copied — mutating the caller's array cannot corrupt the registry", () => {
    const registry = createLayerRegistry();
    const features = [{ id: "P-001", geometry: square }];
    const spec: LayerSpec = { id: "provinces", kind: "province-fill", features, zIndex: 5, visible: true };
    registry.registerLayer(spec);
    features.push({ id: "P-EVIL", geometry: square });
    const query = registry.queryLayer("provinces");
    expect(query.ok && query.layer.featureIds).toEqual(["P-001"]);
  });

  it("30 zero engine types in public signatures: every output survives a JSON round-trip", () => {
    const registry = createLayerRegistry();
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
});
