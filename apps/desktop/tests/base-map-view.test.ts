/**
 * @tst-id TC-0448
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-008058
 * @tst-wbs WBS-008058
 * @tst-owner GEO
 * @tst-status active
 *
 * The base-map view assembly (WBS-008058 acceptance) — the wiring of the
 * bound engine, the committed map-config families and the validated base
 * layers into the MapLibre adapter, over a RECORDING FAKE engine:
 *
 *  - every map tuning value comes from the committed data/geo/map-config.json
 *    (WBS-008034) — the registry family, the picking tolerances and the
 *    zoom family are read from the file, no test-side duplicates;
 *  - the ONE BATCHED RECOLOUR acceptance: the REAL committed dataset
 *    (4,589 provinces) recolours 100% of provinces through ONE
 *    setLayerColors update — the fake engine receives exactly 4,589
 *    setFeatureState calls with (source, id, color), the batched protocol
 *    of rendermap-interface rule 3;
 *  - the boot camera maps the GEO class through the config bands
 *    (class 1 -> the band minimum) and the tracked camera follows the
 *    adapter's camera-changed payloads;
 *  - typed refusals pass through: a registry-refused layer aborts the
 *    assembly (never a partial map); malformed options refuse up front.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildBaseMapLayers,
  createBaseMapView,
} from "../src/map/index.ts";
import type { MapLibreEngine, EngineGeoJsonSource, EngineStyleLayer } from "@farmandeh/render-map/src/index.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

// ---- the committed map-config (WBS-008034 — the wiring is total, no duplicates) ------

interface ConfigParameter { value: number; unit: string }
const config = JSON.parse(readFileSync(join(REPO_ROOT, "data", "geo", "map-config.json"), "utf8")) as {
  tileCache: { maxEntries: ConfigParameter };
  picking: { dynamicSymbolPx: ConfigParameter; citySymbolPx: ConfigParameter };
  layerRegistry: { symbolSetLimit: ConfigParameter; zIndexMin: ConfigParameter; zIndexMax: ConfigParameter };
  zoom: { min: ConfigParameter; max: ConfigParameter; classBoundaries: { worldMaxExclusive: ConfigParameter; regionalMaxExclusive: ConfigParameter; provinceMaxExclusive: ConfigParameter } };
};

const ADAPTER_CONFIG = {
  registry: {
    symbolSetLimit: config.layerRegistry.symbolSetLimit.value,
    zIndexMin: config.layerRegistry.zIndexMin.value,
    zIndexMax: config.layerRegistry.zIndexMax.value,
  },
  picking: {
    symbolPx: config.picking.dynamicSymbolPx.value,
    cityPx: config.picking.citySymbolPx.value,
  },
  zoom: {
    min: config.zoom.min.value,
    max: config.zoom.max.value,
    worldMaxExclusive: config.zoom.classBoundaries.worldMaxExclusive.value,
    regionalMaxExclusive: config.zoom.classBoundaries.regionalMaxExclusive.value,
    provinceMaxExclusive: config.zoom.classBoundaries.provinceMaxExclusive.value,
  },
};

// ---- the recording fake engine --------------------------------------------------------

class RecordingEngine implements MapLibreEngine {
  public readonly sources: string[] = [];
  public readonly styleLayers: EngineStyleLayer[] = [];
  public readonly featureStates: Array<{ source: string; id: string; color: string }> = [];
  public readonly jumps: Array<{ center: { lng: number; lat: number }; zoom: number }> = [];
  public readonly eases: Array<{ center: { lng: number; lat: number }; zoom: number; duration: number }> = [];
  public center = { lng: 0, lat: 0 };
  public zoom = ADAPTER_CONFIG.zoom.min;
  private cameraSettled: (() => void) | null = null;

  addSource(id: string, _source: EngineGeoJsonSource): void {
    this.sources.push(id);
  }

  removeSource(id: string): void {
    this.sources.splice(this.sources.indexOf(id), 1);
  }

  addStyleLayer(layer: EngineStyleLayer): void {
    this.styleLayers.push(layer);
  }

  removeStyleLayer(id: string): void {
    const at = this.styleLayers.findIndex((l) => l.id === id);
    if (at >= 0) this.styleLayers.splice(at, 1);
  }

  setGeoJsonData(): void {
    /* unused by this suite */
  }

  setFeatureState(args: { source: string; id: string; state: { color: string } }): void {
    this.featureStates.push({ source: args.source, id: args.id, color: args.state.color });
  }

  jumpTo(options: { center: { lng: number; lat: number }; zoom: number }): void {
    this.jumps.push(options);
    this.center = { lng: options.center.lng, lat: options.center.lat };
    this.zoom = options.zoom;
  }

  easeTo(options: { center: { lng: number; lat: number }; zoom: number; duration: number }): void {
    this.eases.push(options);
    this.center = { lng: options.center.lng, lat: options.center.lat };
    this.zoom = options.zoom;
  }

  getCenter(): { lng: number; lat: number } {
    return this.center;
  }

  getZoom(): number {
    return this.zoom;
  }

  project(lngLat: { lng: number; lat: number }): { x: number; y: number } {
    return { x: lngLat.lng, y: lngLat.lat };
  }

  onCameraSettled(callback: () => void): void {
    this.cameraSettled = callback;
  }

  onPointerMove(): void {
    /* unused by this suite */
  }

  onEngineError(): void {
    /* unused by this suite */
  }

  onFrameStats(): void {
    /* unused by this suite */
  }

  /** test helper: the engine settled (a user move ended) */
  settle(): void {
    this.cameraSettled?.();
  }
}

// ---- fixtures --------------------------------------------------------------------------

function smallLayers() {
  const rings = [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]];
  return buildBaseMapLayers({
    provincesFeatureCollection: {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { neId: 11, name: "a", admin: "X" }, geometry: { type: "Polygon", coordinates: rings } },
        { type: "Feature", properties: { neId: 12, name: "b", admin: "X" }, geometry: { type: "Polygon", coordinates: rings } },
      ],
    },
    bordersFeatureCollection: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { countryKey: "X", name: "X", provinceCount: 2, source: { dataset: "ne", version: "5.1.2", auditId: "LA-2026-001", derivation: "R7" }, confidence: "high" },
          geometry: { type: "Polygon", coordinates: rings },
        },
      ],
    },
    zBand: { min: ADAPTER_CONFIG.registry.zIndexMin, max: ADAPTER_CONFIG.registry.zIndexMax },
  });
}

const BOOT_CAMERA = { center: { lon: 0, lat: 0 }, zoom: 1, animateMs: 0 };

// ---- the suite --------------------------------------------------------------------------

describe("TC-0448c base-map-view — the assembly over a recording engine", () => {
  it("assembles the layers onto the engine in draw order with the config-injected adapter", async () => {
    const built = smallLayers();
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const engine = new RecordingEngine();
    const view = await createBaseMapView({ engine, config: ADAPTER_CONFIG, layers: built.layers, initialCamera: BOOT_CAMERA });
    expect(view.ok).toBe(true);
    if (!view.ok) return;
    // both sources registered, provinces first (z band floor)
    expect(engine.sources).toEqual(["provinces", "country-borders"]);
    // a fill style layer for the provinces and a line style layer for the borders
    const kinds = engine.styleLayers.map((l) => l.type);
    expect(kinds).toContain("fill");
    expect(kinds).toContain("line");
    expect(view.map).toBeDefined();
  });

  it("applies the boot camera as a jump with the class-1 continuous zoom from the config bands", async () => {
    const built = smallLayers();
    if (!built.ok) return;
    const engine = new RecordingEngine();
    const view = await createBaseMapView({ engine, config: ADAPTER_CONFIG, layers: built.layers, initialCamera: BOOT_CAMERA });
    if (!view.ok) return;
    expect(engine.jumps.length).toBe(1);
    expect(engine.jumps[0]!.zoom).toBe(ADAPTER_CONFIG.zoom.min);
    expect(engine.jumps[0]!.center).toEqual({ lng: 0, lat: 0 });
    expect(engine.eases.length).toBe(0);
  });

  it("seeds the tracked camera with the boot camera and follows camera-changed payloads", async () => {
    const built = smallLayers();
    if (!built.ok) return;
    const engine = new RecordingEngine();
    const view = await createBaseMapView({ engine, config: ADAPTER_CONFIG, layers: built.layers, initialCamera: BOOT_CAMERA });
    if (!view.ok) return;
    expect(view.camera()).toEqual({ center: { lon: 0, lat: 0 }, zoomClass: 1 });
    // a user pointer move settles the engine at a regional-class zoom
    engine.center = { lng: 51.4044, lat: 35.6892 };
    engine.zoom = ADAPTER_CONFIG.zoom.worldMaxExclusive + 0.5;
    engine.settle();
    // the adapter canonicalises the longitude through its wrap function —
    // compare with float tolerance, the class exactly
    expect(view.camera().center.lat).toBe(35.6892);
    expect(view.camera().center.lon).toBeCloseTo(51.4044, 9);
    expect(view.camera().zoomClass).toBe(2);
  });

  it("ONE BATCHED RECOLOUR (acceptance): the real 4,589-province dataset recolours 100% in a single scripted update", async () => {
    const built = buildBaseMapLayers({
      provincesFeatureCollection: JSON.parse(readFileSync(join(REPO_ROOT, "data", "geo", "provinces.geojson"), "utf8")) as never,
      bordersFeatureCollection: JSON.parse(readFileSync(join(REPO_ROOT, "data", "geo", "borders.geojson"), "utf8")) as never,
      zBand: { min: ADAPTER_CONFIG.registry.zIndexMin, max: ADAPTER_CONFIG.registry.zIndexMax },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.counts.provinces).toBe(4589);
    const engine = new RecordingEngine();
    const view = await createBaseMapView({ engine, config: ADAPTER_CONFIG, layers: built.layers, initialCamera: BOOT_CAMERA });
    if (!view.ok) return;
    // the scripted update: every province, one call, deterministic colours
    engine.featureStates.length = 0;
    const updates = built.layers[0]!.features.map((f, i) => ({ layerId: "provinces", featureId: f.id, color: i % 2 === 0 ? "#10243e" : "#173a5e" }));
    view.map.setLayerColors(updates);
    expect(engine.featureStates.length).toBe(4589);
    const byId = new Map(engine.featureStates.map((s) => [s.id, s.color]));
    for (const update of updates) {
      expect(byId.get(update.featureId)).toBe(update.color);
    }
    for (const state of engine.featureStates) {
      expect(state.source).toBe("provinces");
    }
  });

  it("passes a registry layer refusal through as a typed assembly refusal (never a partial map)", async () => {
    const built = smallLayers();
    if (!built.ok) return;
    const outOfBand = { ...built.layers[0]!, zIndex: ADAPTER_CONFIG.registry.zIndexMax + 1 };
    const engine = new RecordingEngine();
    const view = await createBaseMapView({ engine, config: ADAPTER_CONFIG, layers: [outOfBand], initialCamera: BOOT_CAMERA });
    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.error.code).toBe("DESKTOP-MAP-VIEW-LAYER-REFUSED");
    expect(view.error.message).toContain("provinces");
    expect(view.error.message).toContain("RM-LAYER");
    // nothing was rendered
    expect(engine.sources).toEqual([]);
  });

  it("refuses malformed options up front (missing engine / config family / layers / camera)", async () => {
    const built = smallLayers();
    if (!built.ok) return;
    for (const badOptions of [
      { config: ADAPTER_CONFIG, layers: built.layers, initialCamera: BOOT_CAMERA },
      { engine: new RecordingEngine(), layers: built.layers, initialCamera: BOOT_CAMERA },
      { engine: new RecordingEngine(), config: ADAPTER_CONFIG, initialCamera: BOOT_CAMERA },
      { engine: new RecordingEngine(), config: ADAPTER_CONFIG, layers: built.layers },
    ]) {
      const view = await createBaseMapView(badOptions as never);
      expect(view.ok).toBe(false);
      if (view.ok) return;
      expect(view.error.code).toBe("DESKTOP-MAP-VIEW-BAD-CONFIG");
    }
  });
});
