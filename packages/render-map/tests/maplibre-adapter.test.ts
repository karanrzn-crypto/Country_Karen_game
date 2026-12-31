/**
 * @tst-id TC-0447
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,IT
 * @tst-requirement WBS-008057
 * @tst-wbs WBS-008057
 * @tst-owner GEO
 * @tst-status active
 *
 * The MapLibre adapter behind the RenderMap interface (WBS-008057
 * acceptance) — the contract test: EXACTLY 30 numbered contract cases
 * (the acceptance's "30 of 30") plus 5 post-close hardening cases (the
 * TC-0442 growth pattern), driving the adapter ONLY through the six
 * RenderMap methods and the five RenderMap events, over a recording
 * fake engine that implements the plain engine port:
 *
 *  - 100% of RenderMap methods implemented (acceptance): every one of
 *    addLayer / setLayerColors / setSymbols / pick / setCamera / on is
 *    exercised, including its typed refusals;
 *  - 0 MapLibre types in public signatures (acceptance): the module
 *    source imports no engine package (locked by a source scan) and
 *    every handle, pick result and event survives a JSON round-trip;
 *  - every tuning value comes from the committed map tuning parameter
 *    file (data/geo/map-config.json, WBS-008034) — the zoom family (5
 *    parameters) drives the class<->continuous mapping, the
 *    layerRegistry family (3) the registry limits and the picking
 *    family (2) the tolerances: the wiring is total, no test-side
 *    duplicates of the values.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createMapLibreAdapter,
  type MapLibreAdapterOptions,
  type MapLibreEngine,
  type EngineStyleLayer,
  type EngineGeoJsonSource,
  type EngineFeatureCollection,
  type EngineLngLat,
  type RenderMapEvent,
  type RenderMapEventType,
  type LayerSpec,
  type SymbolSpec,
  type PixelPoint,
} from "../src/index.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const DOC_PATH = join(REPO_ROOT, "data", "geo", "map-config.json");
const ADAPTER_SOURCE_PATH = join(REPO_ROOT, "packages", "render-map", "src", "maplibre-adapter.ts");

interface ConfigParameter { value: number; unit: string }
interface CommittedConfig {
  zoom: {
    min: ConfigParameter; max: ConfigParameter;
    classBoundaries: { worldMaxExclusive: ConfigParameter; regionalMaxExclusive: ConfigParameter; provinceMaxExclusive: ConfigParameter };
  };
  picking: { dynamicSymbolPx: ConfigParameter; citySymbolPx: ConfigParameter };
  layerRegistry: { symbolSetLimit: ConfigParameter; zIndexMin: ConfigParameter; zIndexMax: ConfigParameter };
}

const config = JSON.parse(readFileSync(DOC_PATH, "utf8")) as CommittedConfig;
const ZOOM_MIN = config.zoom.min.value;
const ZOOM_WORLD = config.zoom.classBoundaries.worldMaxExclusive.value;
const ZOOM_REGIONAL = config.zoom.classBoundaries.regionalMaxExclusive.value;
const ZOOM_PROVINCE = config.zoom.classBoundaries.provinceMaxExclusive.value;
const ZOOM_MAX = config.zoom.max.value;
const SYMBOL_LIMIT = config.layerRegistry.symbolSetLimit.value;
const Z_MIN = config.layerRegistry.zIndexMin.value;
const Z_MAX = config.layerRegistry.zIndexMax.value;
const DYN_PX = config.picking.dynamicSymbolPx.value;
const CITY_PX = config.picking.citySymbolPx.value;

function adapterOptions(engine: MapLibreEngine, overrides: Partial<MapLibreAdapterOptions> = {}): MapLibreAdapterOptions {
  return {
    engine,
    registry: { symbolSetLimit: SYMBOL_LIMIT, zIndexMin: Z_MIN, zIndexMax: Z_MAX },
    picking: { symbolPx: DYN_PX, cityPx: CITY_PX },
    zoom: {
      min: ZOOM_MIN, max: ZOOM_MAX,
      worldMaxExclusive: ZOOM_WORLD, regionalMaxExclusive: ZOOM_REGIONAL, provinceMaxExclusive: ZOOM_PROVINCE,
    },
    ...overrides,
  };
}

// ---- the recording fake engine ----------------------------------------------------

/** A deterministic in-memory engine implementing the plain port; records every call. */
class RecordingEngine implements MapLibreEngine {
  readonly addedSources = new Map<string, EngineGeoJsonSource>();
  readonly removedSourceIds: string[] = [];
  readonly styleLayerAdds: EngineStyleLayer[] = [];
  readonly removedStyleLayerIds: string[] = [];
  /** the live draw stack, as a real engine orders it (append / remove by id) */
  readonly stack: EngineStyleLayer[] = [];
  readonly featureStates: Array<{ source: string; id: string; state: { color: string } }> = [];
  readonly dataSets: Array<{ source: string; data: EngineFeatureCollection }> = [];
  readonly jumps: Array<{ center: EngineLngLat; zoom: number }> = [];
  readonly eases: Array<{ center: EngineLngLat; zoom: number; duration: number }> = [];
  camera: { center: EngineLngLat; zoom: number } = { center: { lng: 0, lat: 0 }, zoom: 0 };
  /** injectable deterministic projection (default: x = lng, y = -lat) */
  projectImpl: (lngLat: EngineLngLat) => PixelPoint = (p) => ({ x: p.lng, y: -p.lat });
  /** fault injection: the named engine call throws */
  throwIn: { addSource?: Error; setFeatureState?: Error; project?: Error; getCenter?: Error; setGeoJsonData?: Error; addStyleLayer?: Error } = {};
  private readonly settledHandlers: Array<() => void> = [];
  private readonly pointerHandlers: Array<(point: PixelPoint) => void> = [];
  private readonly errorHandlers: Array<(error: { message: string }) => void> = [];
  private readonly frameHandlers: Array<(stats: { fps: number; frameMs: number }) => void> = [];

  addSource(id: string, source: EngineGeoJsonSource): void {
    if (this.throwIn.addSource) throw this.throwIn.addSource;
    this.addedSources.set(id, source);
  }
  removeSource(id: string): void {
    this.removedSourceIds.push(id);
    this.addedSources.delete(id);
  }
  addStyleLayer(layer: EngineStyleLayer): void {
    if (this.throwIn.addStyleLayer) throw this.throwIn.addStyleLayer;
    this.styleLayerAdds.push(layer);
    this.stack.push(layer);
  }
  removeStyleLayer(id: string): void {
    this.removedStyleLayerIds.push(id);
    const index = this.stack.findIndex((layer) => layer.id === id);
    if (index >= 0) this.stack.splice(index, 1);
  }
  setGeoJsonData(sourceId: string, data: EngineFeatureCollection): void {
    if (this.throwIn.setGeoJsonData) throw this.throwIn.setGeoJsonData;
    this.dataSets.push({ source: sourceId, data });
    const source = this.addedSources.get(sourceId);
    if (source) source.data = data;
  }
  setFeatureState(args: { source: string; id: string; state: { color: string } }): void {
    if (this.throwIn.setFeatureState) throw this.throwIn.setFeatureState;
    this.featureStates.push({ source: args.source, id: args.id, state: { ...args.state } });
  }
  jumpTo(options: { center: EngineLngLat; zoom: number }): void {
    this.jumps.push({ center: { ...options.center }, zoom: options.zoom });
  }
  easeTo(options: { center: EngineLngLat; zoom: number; duration: number }): void {
    this.eases.push({ center: { ...options.center }, zoom: options.zoom, duration: options.duration });
  }
  getCenter(): EngineLngLat {
    if (this.throwIn.getCenter) throw this.throwIn.getCenter;
    return { lng: this.camera.center.lng, lat: this.camera.center.lat };
  }
  getZoom(): number {
    return this.camera.zoom;
  }
  project(lngLat: EngineLngLat): PixelPoint {
    if (this.throwIn.project) throw this.throwIn.project;
    return this.projectImpl(lngLat);
  }
  onCameraSettled(callback: () => void): void {
    this.settledHandlers.push(callback);
  }
  onPointerMove(callback: (point: PixelPoint) => void): void {
    this.pointerHandlers.push(callback);
  }
  onEngineError(callback: (error: { message: string }) => void): void {
    this.errorHandlers.push(callback);
  }
  onFrameStats(callback: (stats: { fps: number; frameMs: number }) => void): void {
    this.frameHandlers.push(callback);
  }

  // ---- test drivers (deterministic, in-registration-order delivery) ----
  settle(): void {
    for (const handler of [...this.settledHandlers]) handler();
  }
  pointerMove(x: number, y: number): void {
    for (const handler of [...this.pointerHandlers]) handler({ x, y });
  }
  fireEngineError(message: string): void {
    for (const handler of [...this.errorHandlers]) handler({ message });
  }
  fireFrameStats(fps: number, frameMs: number): void {
    for (const handler of [...this.frameHandlers]) handler({ fps, frameMs });
  }
}

// ---- fixtures ----------------------------------------------------------------------

/** A province layer whose polygon projects to the pixel box (0,0)..(4,-4) — pixel (2,-2) is inside. */
function provinceLayer(id: string, featureId: string, zIndex = 5, visible = true): LayerSpec {
  return {
    id,
    kind: "province-fill",
    features: [{ id: featureId, geometry: { type: "Polygon", coordinates: [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]] } }],
    zIndex,
    visible,
  };
}

/** A province layer covering pixel (10,10) — polygon lon 9..11 / lat -9..-11. */
function provinceLayerAtTenTen(id: string, featureId: string): LayerSpec {
  return {
    id,
    kind: "province-fill",
    features: [{ id: featureId, geometry: { type: "Polygon", coordinates: [[[9, -9], [11, -9], [11, -11], [9, -11], [9, -9]]] } }],
    zIndex: 5,
    visible: true,
  };
}

/** A symbol layer (point placeholder feature); symbols arrive via setSymbols. */
function symbolLayer(id: string, kind: "city-symbol" | "dynamic-symbol" = "dynamic-symbol", zIndex = 10, visible = true): LayerSpec {
  return {
    id,
    kind,
    features: [{ id: `${id}-origin`, geometry: { type: "Point", coordinates: [0, 0] } }],
    zIndex,
    visible,
  };
}

/** A symbol at lon/lat — under the default projection it lands at pixel (lon, -lat). */
function sym(id: string, lon: number, lat: number): SymbolSpec {
  return { id, at: { lon, lat }, iconId: "dot", z: 1, sizePx: 8 };
}

/** Fresh adapter + engine + a render-error tap; one per case. */
function makeAdapter() {
  const engine = new RecordingEngine();
  const adapter = createMapLibreAdapter(adapterOptions(engine));
  const errors: RenderMapEvent[] = [];
  adapter.on("render-error", (e) => errors.push(e));
  return { adapter, engine, errors };
}

function errorCodes(errors: ReadonlyArray<RenderMapEvent>): string[] {
  return errors.filter((e): e is Extract<RenderMapEvent, { type: "render-error" }> => e.type === "render-error").map((e) => e.code);
}

const TOLERANCES = { symbolPx: DYN_PX, cityPx: CITY_PX };

// ---- the 30-case contract ----------------------------------------------------------

describe("TC-0447 MapLibre adapter behind RenderMap — the 30-case contract + 5 hardening cases (WBS-008057)", () => {
  it("01 addLayer resolves the plain handle and builds the engine source + kind style layer (promoteId, visibility baked)", async () => {
    const { adapter, engine } = makeAdapter();
    const handle = await adapter.addLayer(provinceLayer("provinces", "P-001"));
    expect(handle).toEqual({ id: "provinces" }); // the plain spec handle — no engine object
    const source = engine.addedSources.get("provinces");
    expect(source?.type).toBe("geojson");
    expect(source?.promoteId).toBe("id");
    expect(source?.data.features[0]?.properties.id).toBe("P-001"); // the stable game id is the feature-state key
    expect(engine.stack.length).toBe(1);
    const style = engine.stack[0];
    expect(style?.id).toBe("provinces::fill");
    expect(style?.type).toBe("fill");
    expect(style?.source).toBe("provinces");
    expect(style?.layout).toEqual({ visibility: "visible" }); // visible baked into the layout
    expect(JSON.parse(JSON.stringify(handle))).toEqual(handle); // plain data (0 engine types)
  });

  it("02 a later addLayer re-syncs the engine and RE-APPLIES live colours; a same-id replace rebuilds colourless", async () => {
    const { adapter, engine } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    adapter.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    expect(engine.featureStates.length).toBe(1);
    // adding a SECOND layer re-syncs the whole engine — the fresh sources start
    // with empty feature states, so the live colour MUST ride the re-sync
    await adapter.addLayer(provinceLayer("regions", "R-001", 6));
    const reapplied = engine.featureStates.filter((s) => s.source === "provinces" && s.id === "P-001");
    expect(reapplied.length).toBe(2); // the batch + the re-sync re-apply
    expect(reapplied[1]?.state.color).toBe("#FF0000");
    // a full-replace of the same id rebuilds its engine content; the replaced
    // generation starts colourless (the registry's full-replace semantics —
    // colours belong to the feature generation they were set on)
    await adapter.addLayer(provinceLayer("provinces", "P-009"));
    expect(engine.removedSourceIds.filter((id) => id === "provinces").length).toBe(2); // removed on both re-syncs
    expect(engine.addedSources.get("provinces")?.data.features[0]?.properties.id).toBe("P-009");
    expect(engine.featureStates.filter((s) => s.source === "provinces").length).toBe(2); // no new colour — none is live
    expect(engine.stack.map((l) => l.id)).toEqual(["provinces::fill", "regions::fill"]); // (zIndex asc, id asc)
  });

  it("03 addLayer with an empty layer id rejects with the typed refusal, emits render-error and makes ZERO engine calls", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await expect(adapter.addLayer(provinceLayer("", "P-001"))).rejects.toMatchObject({
      ok: false,
      error: { code: "RM-LAYER-EMPTY-ID" },
    });
    expect(errorCodes(errors)).toEqual(["RM-LAYER-EMPTY-ID"]); // rule 6: no silent failure
    expect(engine.addedSources.size).toBe(0);
    expect(engine.styleLayerAdds.length).toBe(0);
    expect(engine.featureStates.length).toBe(0);
  });

  it("04 addLayer outside the committed z band rejects with RM-LAYER-BAD-Z-INDEX", async () => {
    const { adapter, errors } = makeAdapter();
    await expect(adapter.addLayer(provinceLayer("provinces", "P-001", Z_MAX + 1))).rejects.toMatchObject({
      error: { code: "RM-LAYER-BAD-Z-INDEX" },
    });
    await expect(adapter.addLayer(provinceLayer("provinces", "P-001", Z_MIN - 1))).rejects.toMatchObject({
      error: { code: "RM-LAYER-BAD-Z-INDEX" },
    });
    expect(errorCodes(errors)).toEqual(["RM-LAYER-BAD-Z-INDEX", "RM-LAYER-BAD-Z-INDEX"]);
  });

  it("05 addLayer registration refusals pass through typed: duplicate feature id and malformed geometry", async () => {
    const { adapter, errors } = makeAdapter();
    const duplicate: LayerSpec = {
      id: "provinces", kind: "province-fill",
      features: [
        { id: "P-001", geometry: { type: "Point", coordinates: [0, 0] } },
        { id: "P-001", geometry: { type: "Point", coordinates: [1, 1] } },
      ],
      zIndex: 5, visible: true,
    };
    await expect(adapter.addLayer(duplicate)).rejects.toMatchObject({ error: { code: "RM-LAYER-DUP-FEATURE" } });
    const malformed: LayerSpec = {
      id: "provinces", kind: "province-fill",
      features: [{ id: "P-001", geometry: { type: "Polygon", coordinates: [] } }],
      zIndex: 5, visible: true,
    };
    await expect(adapter.addLayer(malformed)).rejects.toMatchObject({ error: { code: "RM-LAYER-BAD-GEOMETRY" } });
    expect(errorCodes(errors)).toEqual(["RM-LAYER-DUP-FEATURE", "RM-LAYER-BAD-GEOMETRY"]);
  });

  it("06 layer-ready fires exactly once per successful add and never on a rejection", async () => {
    const { adapter, errors } = makeAdapter();
    const ready: RenderMapEvent[] = [];
    adapter.on("layer-ready", (e) => ready.push(e));
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    await adapter.addLayer(provinceLayer("cities", "C-001", 6));
    await expect(adapter.addLayer(provinceLayer("", "P-001"))).rejects.toMatchObject({ error: { code: "RM-LAYER-EMPTY-ID" } });
    expect(ready).toEqual([
      { type: "layer-ready", layerId: "provinces" },
      { type: "layer-ready", layerId: "cities" },
    ]);
    expect(errors.filter((e) => e.type === "layer-ready")).toEqual([]);
  });

  it("07 the engine draw order is (zIndex asc, id asc) regardless of registration order", async () => {
    const { adapter, engine } = makeAdapter();
    await adapter.addLayer(provinceLayer("layer-c", "P-003", 10));
    await adapter.addLayer(provinceLayer("layer-a", "P-001", 5));
    await adapter.addLayer(provinceLayer("layer-b", "P-002", 5)); // same z as layer-a: id asc breaks the tie
    expect(engine.stack.map((l) => l.id)).toEqual(["layer-a::fill", "layer-b::fill", "layer-c::fill"]);
  });

  it("08 a valid colour batch applies one setFeatureState per update with the layer's source id", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    adapter.setLayerColors([
      { layerId: "provinces", featureId: "P-001", color: "#00FF00" },
      { layerId: "provinces", featureId: "P-001", color: "#0000FF" }, // last write wins, in batch order
    ]);
    expect(engine.featureStates).toEqual([
      { source: "provinces", id: "P-001", state: { color: "#00FF00" } },
      { source: "provinces", id: "P-001", state: { color: "#0000FF" } },
    ]);
    expect(errors).toEqual([]);
  });

  it("09 an unknown layer id in a colour batch refuses the WHOLE batch atomically with zero engine calls", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    adapter.setLayerColors([
      { layerId: "provinces", featureId: "P-001", color: "#00FF00" },
      { layerId: "nope", featureId: "P-001", color: "#FF0000" },
    ]);
    expect(errorCodes(errors)).toEqual(["RM-LAYER-UNKNOWN"]); // the registry's batch refusal code
    expect(engine.featureStates.length).toBe(0); // atomic: nothing applied
  });

  it("10 a malformed colour refuses the batch atomically (\"#GGGGGG\" is not the format)", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    adapter.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#GGGGGG" }]);
    expect(errorCodes(errors)).toEqual(["RM-LAYER-UNKNOWN"]);
    expect(engine.featureStates.length).toBe(0);
  });

  it("11 \"transparent\" is a legal colour and reaches the engine as-is", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    adapter.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "transparent" }]);
    expect(engine.featureStates).toEqual([{ source: "provinces", id: "P-001", state: { color: "transparent" } }]);
    expect(errors).toEqual([]);
  });

  it("12 an empty colour batch is a legal no-op — no engine calls, no render-error", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    adapter.setLayerColors([]);
    expect(engine.featureStates.length).toBe(0);
    expect(errors).toEqual([]);
  });

  it("13 setSymbols replaces the engine source data with the symbol collection (ids promoted, properties carried)", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(symbolLayer("armies"));
    adapter.setSymbols("armies", [sym("A-1", 10, -10), sym("A-2", 20, -20)]);
    expect(engine.dataSets.length).toBe(1);
    const applied = engine.dataSets[0];
    expect(applied?.source).toBe("armies");
    expect(applied?.data.type).toBe("FeatureCollection");
    expect(applied?.data.features).toEqual([
      { type: "Feature", geometry: { type: "Point", coordinates: [10, -10] }, properties: { id: "A-1", iconId: "dot", sizePx: 8, z: 1 } },
      { type: "Feature", geometry: { type: "Point", coordinates: [20, -20] }, properties: { id: "A-2", iconId: "dot", sizePx: 8, z: 1 } },
    ]);
    expect(errors).toEqual([]);
  });

  it("14 setSymbols enforces the committed symbol ceiling: exactly the limit passes, limit+1 refuses", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(symbolLayer("armies"));
    const atLimit: SymbolSpec[] = [];
    for (let i = 0; i < SYMBOL_LIMIT; i += 1) atLimit.push(sym(`A-${i}`, 0, 0));
    adapter.setSymbols("armies", atLimit);
    expect(engine.dataSets.length).toBe(1);
    const refused = [...atLimit, sym("A-overflow", 0, 0)];
    adapter.setSymbols("armies", refused);
    expect(errorCodes(errors)).toEqual(["RM-LAYER-SYMBOL-LIMIT"]);
    expect(engine.dataSets.length).toBe(1); // the refused set never reached the engine
  });

  it("15 setSymbols on a non-symbol layer kind refuses with RM-LAYER-NOT-SYMBOL-LAYER", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    adapter.setSymbols("provinces", [sym("A-1", 0, 0)]);
    expect(errorCodes(errors)).toEqual(["RM-LAYER-NOT-SYMBOL-LAYER"]);
    expect(engine.dataSets.length).toBe(0);
  });

  it("16 setSymbols refuses duplicate and malformed symbols with RM-LAYER-BAD-SYMBOL", async () => {
    const { adapter, errors } = makeAdapter();
    await adapter.addLayer(symbolLayer("armies"));
    adapter.setSymbols("armies", [sym("A-1", 0, 0), sym("A-1", 5, -5)]);
    expect(errorCodes(errors)).toEqual(["RM-LAYER-BAD-SYMBOL"]);
    adapter.setSymbols("armies", [{ ...sym("A-2", 0, 0), sizePx: 0 }]); // sizePx must be > 0
    expect(errorCodes(errors)).toEqual(["RM-LAYER-BAD-SYMBOL", "RM-LAYER-BAD-SYMBOL"]);
  });

  it("17 pick answers a province through the projection; cross-layer ties break to the smallest stable id", async () => {
    const { adapter, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("west", "P-002"));
    await adapter.addLayer(provinceLayer("east", "P-001")); // both cover pixel (2,-2)
    const hit = adapter.pick({ at: { x: 2, y: -2 }, tolerancesPx: TOLERANCES });
    expect(hit).toEqual({ kind: "province", id: "P-001", distancePx: 0 }); // smallest id across layers
    expect(errors).toEqual([]);
  });

  it("18 a dynamic symbol beats the province beneath it (GEO.013 priority 1 > 3, tier routing by layer kind)", async () => {
    const { adapter } = makeAdapter();
    await adapter.addLayer(provinceLayerAtTenTen("provinces", "P-001"));
    await adapter.addLayer(symbolLayer("armies", "dynamic-symbol"));
    adapter.setSymbols("armies", [sym("A-1", 10, -10)]); // lands exactly on pixel (10,10), inside the province
    const hit = adapter.pick({ at: { x: 10, y: 10 }, tolerancesPx: TOLERANCES });
    expect(hit).toEqual({ kind: "symbol", id: "A-1", distancePx: 0 });
  });

  it("19 the city tier uses its own tolerance and breaks same-tier ties to the smallest id", async () => {
    const { adapter } = makeAdapter();
    await adapter.addLayer(symbolLayer("cities", "city-symbol"));
    // two cities, each CITY_PX / 2 - 0.5 px from the pick point -> both inside the tolerance
    const offset = CITY_PX / 2 - 0.5;
    adapter.setSymbols("cities", [sym("C-002", 10, -10 + offset), sym("C-001", 10, -10 - offset)]);
    const hit = adapter.pick({ at: { x: 10, y: 10 }, tolerancesPx: TOLERANCES });
    expect(hit).toMatchObject({ kind: "city", id: "C-001" });
    expect(hit.kind === "city" && hit.distancePx).toBeCloseTo(offset, 10);
  });

  it("20 invisible layers and non-fill kinds never take part in picking", async () => {
    const { adapter } = makeAdapter();
    await adapter.addLayer(provinceLayer("hidden", "P-001", 5, false)); // invisible province over the point
    await adapter.addLayer({
      id: "borders", kind: "province-border",
      features: [{ id: "B-001", geometry: { type: "Polygon", coordinates: [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]] } }],
      zIndex: 6, visible: true,
    }); // a visible line layer is not a pick target
    await adapter.addLayer(symbolLayer("ghost", "dynamic-symbol", 7, false));
    adapter.setSymbols("ghost", [sym("G-1", 2, -2)]); // invisible symbol layer
    expect(adapter.pick({ at: { x: 2, y: -2 }, tolerancesPx: TOLERANCES })).toEqual({ kind: "none" });
  });

  it("21 pick is pure per (query, camera): same query twice is deep-equal; a camera change re-projects the world", async () => {
    const { adapter, engine } = makeAdapter();
    // a camera-dependent projection (like a real engine): moving the camera moves every pixel
    engine.projectImpl = (p) => ({
      x: (p.lng - engine.camera.center.lng) * 2 ** engine.camera.zoom,
      y: -(p.lat - engine.camera.center.lat) * 2 ** engine.camera.zoom,
    });
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    const query = { at: { x: 2, y: -2 }, tolerancesPx: TOLERANCES };
    const first = adapter.pick(query);
    expect(first).toEqual({ kind: "province", id: "P-001", distancePx: 0 });
    expect(adapter.pick(query)).toEqual(first); // purity: same query + same camera => same result
    engine.camera = { center: { lng: 10, lat: 0 }, zoom: 0 }; // the engine moved (no settle needed for pick)
    expect(adapter.pick(query)).toEqual({ kind: "none" }); // the same query now misses — the world re-projected
    engine.camera = { center: { lng: 0, lat: 0 }, zoom: 0 };
    expect(adapter.pick(query)).toEqual(first); // and back
  });

  it("22 an invalid tolerance is the typed RM-PICK-BAD-TOLERANCE render-error and the signature still answers none", async () => {
    const { adapter, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    const result = adapter.pick({ at: { x: 2, y: -2 }, tolerancesPx: { symbolPx: -1, cityPx: CITY_PX } });
    expect(result).toEqual({ kind: "none" }); // PickResult has no error channel — render-error carries it
    expect(errorCodes(errors)).toEqual(["RM-PICK-BAD-TOLERANCE"]);
  });

  it("23 setCamera maps GEO classes to the committed band lower bounds (class 1 -> min, 2 -> world, 3 -> regional, 4 -> province)", async () => {
    const { adapter, engine, errors } = makeAdapter();
    adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 1, animateMs: 0 });
    adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 2, animateMs: 0 });
    adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 3, animateMs: 0 });
    adapter.setCamera({ center: { lon: 45, lat: 45 }, zoom: 4, animateMs: 0 });
    expect(engine.jumps.map((j) => j.zoom)).toEqual([ZOOM_MIN, ZOOM_WORLD, ZOOM_REGIONAL, ZOOM_PROVINCE]);
    expect(engine.jumps[3]?.center).toEqual({ lng: 45, lat: 45 }); // lon/lat -> engine lng/lat
    expect(engine.eases.length).toBe(0);
    expect(errors).toEqual([]);
  });

  it("24 animateMs 0 jumps and animateMs > 0 eases over exactly that duration", async () => {
    const { adapter, engine, errors } = makeAdapter();
    adapter.setCamera({ center: { lon: 1, lat: 2 }, zoom: 3, animateMs: 0 });
    expect(engine.jumps.length).toBe(1);
    expect(engine.eases.length).toBe(0);
    adapter.setCamera({ center: { lon: 1, lat: 2 }, zoom: 4, animateMs: 400 });
    expect(engine.jumps.length).toBe(1);
    expect(engine.eases).toEqual([{ center: { lng: 1, lat: 2 }, zoom: ZOOM_PROVINCE, duration: 400 }]);
    expect(errors).toEqual([]);
  });

  it("25 setCamera refusals are typed and leave the engine untouched (zoom, centre, animation)", async () => {
    const { adapter, engine, errors } = makeAdapter();
    adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 0, animateMs: 0 }); // class 0 does not exist
    adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 2.5, animateMs: 0 }); // not an integer class
    adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 5, animateMs: 0 }); // class 5 does not exist
    adapter.setCamera({ center: { lon: 200, lat: 0 }, zoom: 2, animateMs: 0 }); // lon out of WGS84
    adapter.setCamera({ center: { lon: 0, lat: 91 }, zoom: 2, animateMs: 0 }); // lat out of WGS84
    adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 2, animateMs: -1 }); // negative animation
    expect(errorCodes(errors)).toEqual([
      "RM-AD-CAMERA-BAD-ZOOM", "RM-AD-CAMERA-BAD-ZOOM", "RM-AD-CAMERA-BAD-ZOOM",
      "RM-AD-CAMERA-BAD-CENTER", "RM-AD-CAMERA-BAD-CENTER", "RM-AD-CAMERA-BAD-ANIMATION",
    ]);
    expect(engine.jumps.length).toBe(0);
    expect(engine.eases.length).toBe(0);
  });

  it("26 a camera settle emits camera-changed + view-changed with the derived class; unchanged payloads dedupe", async () => {
    const { adapter, engine, errors } = makeAdapter();
    const cameraEvents: RenderMapEvent[] = [];
    const viewEvents: Array<{ type: string; zoom: number; center: { lon: number; lat: number } }> = [];
    adapter.on("camera-changed", (e) => cameraEvents.push(e));
    const viewSub = adapter.mapEvents.on("view-changed", (e) => {
      if (e.type === "view-changed") viewEvents.push({ type: e.type, zoom: e.zoom, center: { lon: e.center.lon, lat: e.center.lat } });
    });
    expect(viewSub.ok).toBe(true);
    engine.camera = { center: { lng: 20, lat: 30 }, zoom: ZOOM_WORLD + 1.4 }; // inside the regional band
    engine.settle();
    expect(cameraEvents).toEqual([{ type: "camera-changed", center: { lon: 20, lat: 30 }, zoom: 2 }]);
    expect(viewEvents).toEqual([{ type: "view-changed", zoom: 2, center: { lon: 20, lat: 30 } }]);
    engine.camera = { center: { lng: 20, lat: 30 }, zoom: ZOOM_WORLD + 0.5 }; // same centre, same class
    engine.settle();
    expect(cameraEvents.length).toBe(1); // payload dedupe — a continuous zoom inside one class is invisible
    expect(viewEvents.length).toBe(1);
    engine.camera = { center: { lng: 20, lat: 30 }, zoom: ZOOM_MIN + 0.5 }; // crosses into the world class
    engine.settle();
    expect(cameraEvents[1]).toEqual({ type: "camera-changed", center: { lon: 20, lat: 30 }, zoom: 1 });
    expect(viewEvents[1]).toEqual({ type: "view-changed", zoom: 1, center: { lon: 20, lat: 30 } });
    // engine longitudes are canonicalised into [-180, 180): a real MapLibre camera
    // keeps an UNWRAPPED longitude during long pans — 380 deg == 20 deg, so this
    // settle carries the SAME payload as the previous one and is deduped
    engine.camera = { center: { lng: 380, lat: 30 }, zoom: ZOOM_MIN + 0.5 };
    engine.settle();
    expect(cameraEvents.length).toBe(2); // no third event — the canonicalised payload is unchanged
    expect(viewEvents.length).toBe(2);
    expect(errors).toEqual([]);
  });

  it("27 pick-hover fires on target change, dedupes repeats, and province-hovered follows (id then null)", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    const hovers: RenderMapEvent[] = [];
    const provinceHovers: Array<{ type: string; provinceId: string | null }> = [];
    adapter.on("pick-hover", (e) => hovers.push(e));
    const hoverSub = adapter.mapEvents.on("province-hovered", (e) => {
      if (e.type === "province-hovered") provinceHovers.push({ type: e.type, provinceId: e.provinceId });
    });
    expect(hoverSub.ok).toBe(true);
    engine.pointerMove(2, -2); // inside the province
    expect(hovers).toEqual([{ type: "pick-hover", result: { kind: "province", id: "P-001", distancePx: 0 } }]);
    expect(provinceHovers).toEqual([{ type: "province-hovered", provinceId: "P-001" }]);
    engine.pointerMove(2, -2); // same target — deduped
    expect(hovers.length).toBe(1);
    expect(provinceHovers.length).toBe(1);
    engine.pointerMove(500, 500); // ocean — the hover clears
    expect(hovers[1]).toEqual({ type: "pick-hover", result: { kind: "none" } });
    expect(provinceHovers).toEqual([
      { type: "province-hovered", provinceId: "P-001" },
      { type: "province-hovered", provinceId: null },
    ]);
    expect(errors).toEqual([]);
  });

  it("28 engine telemetry and failure paths: frame-stats forwarded, engine errors and throws become RM-AD-ENGINE-ERROR", async () => {
    const { adapter, engine, errors } = makeAdapter();
    const frames: RenderMapEvent[] = [];
    adapter.on("frame-stats", (e) => frames.push(e));
    engine.fireFrameStats(60, 16.6);
    expect(frames).toEqual([{ type: "frame-stats", fps: 60, frameMs: 16.6 }]);
    expect(JSON.parse(JSON.stringify(frames[0]))).toEqual(frames[0]); // plain data
    engine.fireEngineError("webgl context lost");
    expect(errorCodes(errors)).toEqual(["RM-AD-ENGINE-ERROR"]);
    engine.throwIn.addSource = new Error("source add failed");
    await expect(adapter.addLayer(provinceLayer("provinces", "P-001"))).rejects.toMatchObject({
      error: { code: "RM-AD-ENGINE-ERROR" },
    });
    delete engine.throwIn.addSource;
    await adapter.addLayer(provinceLayer("provinces", "P-001")); // the next addLayer heals the engine state
    expect(engine.stack.map((l) => l.id)).toEqual(["provinces::fill"]);
    engine.throwIn.project = new Error("projection failed");
    expect(adapter.pick({ at: { x: 2, y: -2 }, tolerancesPx: TOLERANCES })).toEqual({ kind: "none" });
    expect(errorCodes(errors)).toEqual(["RM-AD-ENGINE-ERROR", "RM-AD-ENGINE-ERROR", "RM-AD-ENGINE-ERROR"]);
  });

  it("29 on() refuses unknown types and non-functions, and unsubscribe stops delivery (idempotent)", async () => {
    const { adapter, errors } = makeAdapter();
    const noopUnknown = adapter.on("bogus" as RenderMapEventType, () => {});
    expect(typeof noopUnknown).toBe("function");
    expect(errorCodes(errors)).toEqual(["RM-AD-EVENT-UNKNOWN-TYPE"]);
    const noopHandler = adapter.on("layer-ready", "not-a-function" as unknown as () => void);
    expect(typeof noopHandler).toBe("function");
    expect(errorCodes(errors)).toEqual(["RM-AD-EVENT-UNKNOWN-TYPE", "RM-AD-EVENT-BAD-HANDLER"]);
    const seen: RenderMapEvent[] = [];
    const unsubscribe = adapter.on("layer-ready", (e) => seen.push(e));
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    expect(seen.length).toBe(1);
    unsubscribe();
    unsubscribe(); // idempotent
    await adapter.addLayer(provinceLayer("cities", "C-001", 6));
    expect(seen.length).toBe(1); // no delivery after unsubscribe
  });

  it("30 a misconfigured adapter refuses every method (RM-AD-BAD-CONFIG) and the module imports no engine package", async () => {
    const engine = new RecordingEngine();
    const adapter = createMapLibreAdapter(adapterOptions(engine, { picking: { symbolPx: -1, cityPx: CITY_PX } }));
    const errors: RenderMapEvent[] = [];
    adapter.on("render-error", (e) => errors.push(e));
    await expect(adapter.addLayer(provinceLayer("provinces", "P-001"))).rejects.toMatchObject({
      error: { code: "RM-AD-BAD-CONFIG" },
    });
    adapter.setLayerColors([{ layerId: "provinces", featureId: "P-001", color: "#FF0000" }]);
    adapter.setSymbols("provinces", [sym("A-1", 0, 0)]);
    adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 1, animateMs: 0 });
    expect(adapter.pick({ at: { x: 1, y: 1 }, tolerancesPx: TOLERANCES })).toEqual({ kind: "none" });
    expect(errorCodes(errors)).toEqual([
      "RM-AD-BAD-CONFIG", "RM-AD-BAD-CONFIG", "RM-AD-BAD-CONFIG", "RM-AD-BAD-CONFIG", "RM-AD-BAD-CONFIG",
    ]);
    expect(engine.jumps.length).toBe(0); // the engine was never touched
    // 0 MapLibre types in public signatures (acceptance): the adapter module
    // is engine-package-free — no maplibre-gl import/require can exist in it
    // (the scan matches the module specifier, not the documentation prose)
    const source = readFileSync(ADAPTER_SOURCE_PATH, "utf8");
    expect(/(?:from\s+|import\s+|require\(\s*)["']maplibre-gl/.test(source)).toBe(false);
  });

  // ---- the 5 post-close hardening cases (the TC-0442 growth pattern) ------

  it("31 unusable engine frame statistics are refused with RM-AD-BAD-FRAME-STATS and never forwarded", async () => {
    const { adapter, engine, errors } = makeAdapter();
    const frames: RenderMapEvent[] = [];
    adapter.on("frame-stats", (e) => frames.push(e));
    engine.fireFrameStats(-1, 16); // negative fps
    engine.fireFrameStats(60, Number.NaN); // non-finite frameMs
    expect(frames).toEqual([]); // nothing forwarded
    expect(errorCodes(errors)).toEqual(["RM-AD-BAD-FRAME-STATS", "RM-AD-BAD-FRAME-STATS"]);
    engine.fireFrameStats(60, 16.6); // valid statistics still flow after the refusals
    expect(frames).toEqual([{ type: "frame-stats", fps: 60, frameMs: 16.6 }]);
  });

  it("32 an unreadable engine camera answers pick with none + RM-AD-ENGINE-ERROR and a settle emits nothing", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    const cameraEvents: RenderMapEvent[] = [];
    adapter.on("camera-changed", (e) => cameraEvents.push(e));
    engine.throwIn.getCenter = new Error("getCenter failed");
    expect(adapter.pick({ at: { x: 2, y: -2 }, tolerancesPx: TOLERANCES })).toEqual({ kind: "none" });
    engine.settle(); // the settle cannot read the camera either — no event
    expect(cameraEvents).toEqual([]);
    expect(errorCodes(errors)).toEqual(["RM-AD-ENGINE-ERROR", "RM-AD-ENGINE-ERROR"]);
    delete engine.throwIn.getCenter;
    engine.camera = { center: { lng: 0, lat: 91.5 }, zoom: 1 }; // latitude outside WGS84
    engine.settle();
    expect(adapter.pick({ at: { x: 2, y: -2 }, tolerancesPx: TOLERANCES })).toEqual({ kind: "none" }); // refused, not fabricated
    expect(cameraEvents).toEqual([]);
    expect(errorCodes(errors)).toEqual(["RM-AD-ENGINE-ERROR", "RM-AD-ENGINE-ERROR", "RM-AD-ENGINE-ERROR", "RM-AD-ENGINE-ERROR"]);
    engine.camera = { center: { lng: 0, lat: 0 }, zoom: 0 }; // recovered
    expect(adapter.pick({ at: { x: 2, y: -2 }, tolerancesPx: TOLERANCES })).toEqual({ kind: "province", id: "P-001", distancePx: 0 });
  });

  it("33 an engine throw in the per-frame paths becomes the typed render-error and the next addLayer heals", async () => {
    const { adapter, engine, errors } = makeAdapter();
    await adapter.addLayer(symbolLayer("armies"));
    engine.throwIn.setGeoJsonData = new Error("data replace failed");
    adapter.setSymbols("armies", [sym("A-1", 1, -1)]); // registry ok, engine refuses
    expect(errorCodes(errors)).toEqual(["RM-AD-ENGINE-ERROR"]);
    engine.throwIn.setFeatureState = new Error("feature state failed");
    adapter.setLayerColors([{ layerId: "armies", featureId: "armies-origin", color: "#FF0000" }]);
    expect(errorCodes(errors)).toEqual(["RM-AD-ENGINE-ERROR", "RM-AD-ENGINE-ERROR"]);
    engine.throwIn.addStyleLayer = new Error("layer add failed");
    await expect(adapter.addLayer(provinceLayer("provinces", "P-001", 5))).rejects.toMatchObject({
      error: { code: "RM-AD-ENGINE-ERROR" },
    });
    delete engine.throwIn.setGeoJsonData;
    delete engine.throwIn.setFeatureState;
    delete engine.throwIn.addStyleLayer;
    await adapter.addLayer(provinceLayer("regions", "R-001", 6)); // the healing re-sync
    expect(engine.stack.map((l) => l.id)).toEqual(["provinces::fill", "regions::fill", "armies::symbol"]); // (zIndex asc, id asc)
    // the registry kept the symbol set through the engine failure — the healing
    // re-sync carried it back onto the engine
    expect(engine.addedSources.get("armies")?.data.features[0]?.properties.id).toBe("A-1");
  });

  it("34 the refused adapter's event channel validates and delivers (the only observability into the refusals)", async () => {
    const engine = new RecordingEngine();
    const adapter = createMapLibreAdapter(adapterOptions(engine, { picking: { symbolPx: -1, cityPx: CITY_PX } }));
    const errors: RenderMapEvent[] = [];
    const noopUnknown = adapter.on("bogus" as RenderMapEventType, () => {});
    expect(typeof noopUnknown).toBe("function");
    expect(errors).toEqual([]); // the refusal is only observable to REGISTERED render-error handlers
    const unsubscribe = adapter.on("render-error", (e) => errors.push(e));
    adapter.on("layer-ready", "not-a-function" as unknown as () => void);
    expect(errors.map((e) => (e.type === "render-error" ? e.code : ""))).toEqual(["RM-AD-EVENT-BAD-HANDLER"]);
    await expect(adapter.addLayer(provinceLayer("provinces", "P-001"))).rejects.toMatchObject({
      error: { code: "RM-AD-BAD-CONFIG" },
    });
    expect(errors.map((e) => (e.type === "render-error" ? e.code : ""))).toEqual([
      "RM-AD-EVENT-BAD-HANDLER", "RM-AD-BAD-CONFIG",
    ]);
    unsubscribe();
    adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 1, animateMs: 0 });
    expect(errors.length).toBe(2); // no delivery after unsubscribe
  });

  it("35 a handler unsubscribing itself mid-emit still receives the in-flight event (snapshot delivery)", async () => {
    const { adapter, engine } = makeAdapter();
    const order: string[] = [];
    const first: string[] = [];
    let unsubscribeFirst: () => void = () => {};
    unsubscribeFirst = adapter.on("pick-hover", () => {
      first.push("pick-hover");
      unsubscribeFirst(); // self-unsubscribe DURING the emit
      order.push("first");
    });
    const second: string[] = [];
    adapter.on("pick-hover", () => {
      second.push("pick-hover");
      order.push("second"); // still runs — the snapshot keeps it in this emit
    });
    await adapter.addLayer(provinceLayer("provinces", "P-001"));
    engine.pointerMove(2, -2); // one pick-hover, delivered to both
    engine.pointerMove(500, 500); // hover cleared — only the second handler hears it
    expect(first).toEqual(["pick-hover"]);
    expect(second).toEqual(["pick-hover", "pick-hover"]);
    expect(order).toEqual(["first", "second", "second"]); // subscription order, in-flight preserved
  });
});
