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
 * The desktop-edge engine binding (WBS-008058 acceptance) — dumb
 * arg-shuffling over a RECORDING FAKE of the real maplibregl.Map slice:
 *
 *  - every port method forwards its arguments to the real map EXACTLY
 *    (identity of the objects, order of the calls) — zero logic between
 *    the port and the map;
 *  - the failure discipline of the port contract: a synchronous MapLibre
 *    throw NEVER escapes — it becomes an onEngineError report; the map's
 *    own 'error' events route into the same channel; a missing GeoJSON
 *    source is reported, not thrown;
 *  - the event wiring: onCameraSettled = 'moveend', onPointerMove =
 *    'mousemove' with e.point, onFrameStats accepted and never fired;
 *  - read methods return PLAIN DATA copies (the engine-types-inside
 *    rule), JSON round-trip clean.
 */
import { describe, expect, it } from "vitest";
import { bindMapLibreEngine, type MapLibreMapLike } from "../src/map/index.ts";

// ---- the recording fake of the real maplibregl.Map slice ---------------------------

interface RecordedCall {
  method: string;
  args: unknown[];
}

class FakeMap implements MapLibreMapLike {
  public readonly calls: RecordedCall[] = [];
  public readonly listeners = new Map<string, Array<(event: unknown) => void>>();
  /** when set, the next call of this method throws with this message */
  public throwOn: { method: string; message: string } | null = null;
  public sources: Record<string, { setDataCalls: unknown[] }> = {};
  public center = { lng: 51.4044, lat: 35.6892 };
  public zoom = 3.5;

  private record(method: string, ...args: unknown[]): void {
    if (this.throwOn !== null && this.throwOn.method === method) {
      const message = this.throwOn.message;
      this.throwOn = null;
      throw new Error(message);
    }
    this.calls.push({ method, args });
  }

  addSource(id: string, source: unknown): void {
    this.record("addSource", id, source);
  }

  removeSource(id: string): void {
    this.record("removeSource", id);
  }

  addLayer(layer: unknown): void {
    this.record("addLayer", layer);
  }

  removeLayer(id: string): void {
    this.record("removeLayer", id);
  }

  getSource(id: string): { setData(data: unknown): void } | undefined {
    this.record("getSource", id);
    return this.sources[id];
  }


  setFeatureState(target: { source: string; id: string | number }, state: { color: string }): void {
    this.record("setFeatureState", target, state);
  }

  jumpTo(options: { center: { lng: number; lat: number }; zoom: number }): void {
    this.record("jumpTo", options);
  }

  easeTo(options: { center: { lng: number; lat: number }; zoom: number; duration: number }): void {
    this.record("easeTo", options);
  }

  getCenter(): { lng: number; lat: number } {
    return this.center;
  }

  getZoom(): number {
    return this.zoom;
  }

  project(lngLat: { lng: number; lat: number }): { x: number; y: number } {
    return { x: lngLat.lng * 10, y: lngLat.lat * 10 };
  }

  on(type: string, listener: (event: unknown) => void): unknown {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
    return this;
  }

  /** test helper: emit an engine event */
  emit(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }

  callsOf(method: string): RecordedCall[] {
    return this.calls.filter((c) => c.method === method);
  }
}

function sourceSpec(): { type: "geojson"; data: { type: "FeatureCollection"; features: unknown[] }; promoteId: "id" } {
  return { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "id" };
}

// ---- the suite ---------------------------------------------------------------------

describe("TC-0448a bind-maplibre-engine — dumb arg-shuffling over the real map slice", () => {
  it("forwards addSource with the id and the source object identity", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    const spec = sourceSpec();
    engine.addSource("provinces", spec);
    const call = map.callsOf("addSource")[0]!;
    expect(call.args[0]).toBe("provinces");
    expect(call.args[1]).toBe(spec);
  });

  it("forwards removeSource / addStyleLayer / removeStyleLayer verbatim", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    const layer = { id: "provinces::fill", type: "fill", source: "provinces", layout: {} };
    engine.addStyleLayer(layer);
    engine.removeStyleLayer("provinces::fill");
    engine.removeSource("provinces");
    expect(map.callsOf("addLayer")[0]!.args[0]).toBe(layer);
    expect(map.callsOf("removeLayer")[0]!.args[0]).toBe("provinces::fill");
    expect(map.callsOf("removeSource")[0]!.args[0]).toBe("provinces");
  });

  it("forwards setFeatureState as the map's two-argument shape with the id split out", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    engine.setFeatureState({ source: "provinces", id: "12345", state: { color: "#aabbcc" } });
    const call = map.callsOf("setFeatureState")[0]!;
    expect(call.args[0]).toEqual({ source: "provinces", id: "12345" });
    expect(call.args[1]).toEqual({ color: "#aabbcc" });
  });

  it("routes setGeoJsonData through the source's setData, not a map method", () => {
    const map = new FakeMap();
    const dataSink: unknown[] = [];
    map.sources["symbols"] = { setData: (d: unknown) => dataSink.push(d) };
    const engine = bindMapLibreEngine(map);
    const data = { type: "FeatureCollection", features: [] };
    engine.setGeoJsonData("symbols", data as never);
    expect(dataSink).toEqual([data]);
    expect(map.callsOf("getSource").length).toBe(1);
    expect(map.callsOf("addLayer").length).toBe(0);
  });

  it("reports setGeoJsonData on a non-GeoJSON source (no setData) through the engine-error channel", () => {
    const map = new FakeMap();
    map.sources["raster"] = {} as never; // a source without setData (image/raster/video kinds)
    const engine = bindMapLibreEngine(map);
    const reports: string[] = [];
    engine.onEngineError((e) => reports.push(e.message));
    expect(() => engine.setGeoJsonData("raster", { type: "FeatureCollection", features: [] })).not.toThrow();
    expect(reports).toEqual(['setGeoJsonData: source "raster" has no setData (not a GeoJSON source)']);
  });

  it("reports setGeoJsonData on a missing source through the engine-error channel instead of throwing", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    const reports: string[] = [];
    engine.onEngineError((e) => reports.push(e.message));
    expect(() => engine.setGeoJsonData("absent", { type: "FeatureCollection", features: [] })).not.toThrow();
    expect(reports).toEqual(['setGeoJsonData: source "absent" not found']);
  });

  it("forwards jumpTo and easeTo options verbatim", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    const jump = { center: { lng: 0, lat: 0 }, zoom: 1.5 };
    const ease = { center: { lng: 10, lat: 20 }, zoom: 4.25, duration: 250 };
    engine.jumpTo(jump);
    engine.easeTo(ease);
    expect(map.callsOf("jumpTo")[0]!.args[0]).toBe(jump);
    expect(map.callsOf("easeTo")[0]!.args[0]).toBe(ease);
  });

  it("returns the camera as plain data copies (mutation of the engine object never leaks)", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    const a = engine.getCenter();
    const b = engine.getCenter();
    expect(a).toEqual({ lng: 51.4044, lat: 35.6892 });
    expect(a).not.toBe(b);
    a.lng = -999;
    expect(engine.getCenter()).toEqual({ lng: 51.4044, lat: 35.6892 });
    expect(engine.getZoom()).toBe(3.5);
    expect(JSON.parse(JSON.stringify(engine.project({ lng: 2, lat: 3 })))).toEqual({ x: 20, y: 30 });
  });

  it("converts a synchronous MapLibre throw into an engine-error report (never escapes)", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    const reports: string[] = [];
    engine.onEngineError((e) => reports.push(e.message));
    map.throwOn = { method: "addSource", message: "boom: duplicate source" };
    expect(() => engine.addSource("x", sourceSpec())).not.toThrow();
    expect(reports).toEqual(["boom: duplicate source"]);
  });

  it("routes the map's own 'error' events into the engine-error channel from construction", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    const reports: string[] = [];
    engine.onEngineError((e) => reports.push(e.message));
    map.emit("error", { error: { message: "worker parse failure" } });
    map.emit("error", { error: new Error("style failure") });
    map.emit("error", { error: 42 });
    expect(reports).toEqual(["worker parse failure", "style failure", "42"]);
  });

  it("delivers engine errors to every listener in order", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    const order: string[] = [];
    engine.onEngineError(() => order.push("first"));
    engine.onEngineError(() => order.push("second"));
    map.emit("error", { error: { message: "m" } });
    expect(order).toEqual(["first", "second"]);
  });

  it("wires onCameraSettled to the map's 'moveend'", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    let settled = 0;
    engine.onCameraSettled(() => {
      settled += 1;
    });
    map.emit("moveend", {});
    map.emit("moveend", {});
    expect(settled).toBe(2);
  });

  it("wires onPointerMove to 'mousemove' with the CSS pixel point, ignoring malformed payloads", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    const points: Array<{ x: number; y: number }> = [];
    engine.onPointerMove((p) => points.push(p));
    map.emit("mousemove", { point: { x: 12.5, y: 40 } });
    map.emit("mousemove", { point: { x: "bad", y: 40 } });
    map.emit("mousemove", {});
    expect(points).toEqual([{ x: 12.5, y: 40 }]);
  });

  it("accepts onFrameStats and never fires it (no per-frame hook under MapLibre)", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    expect(() => engine.onFrameStats(() => { /* telemetry-only channel */ })).not.toThrow();
    // wire the two real channels too, then verify the engine subscribes
    // exactly: 'error' from construction, 'moveend' + 'mousemove' from the
    // port — and NO channel for frame stats
    engine.onCameraSettled(() => { /* settle */ });
    engine.onPointerMove(() => { /* hover */ });
    expect([...map.listeners.keys()].sort()).toEqual(["error", "mousemove", "moveend"]);
  });

  it("the engine-error channel is live before any port method registers (async load failures are never lost)", () => {
    const map = new FakeMap();
    const engine = bindMapLibreEngine(map);
    // an error fires before any listener is attached to the OTHER channels
    const reports: string[] = [];
    engine.onEngineError((e) => reports.push(e.message));
    map.emit("error", { error: { message: "early" } });
    expect(reports).toEqual(["early"]);
  });
});
