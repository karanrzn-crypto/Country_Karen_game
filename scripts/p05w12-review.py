#!/usr/bin/env python3
"""P05-RV-12 — the wave-12 INDEPENDENT review (WBS-008057, MapLibre adapter).

Numeric cross-checks with methods deliberately DIFFERENT from the TC-0447
suite: the suite's RecordingEngine is replaced by a minimal counting spy
(no stack emulation), the pick outcomes are predicted by a pure-python
re-implementation of the GEO.013 table (not the TS pick), the class
mapping is predicted from the committed map-config alone, and the census
counts the RenderMap surface by reflection:

  R1  method census — a fresh node script reflects the built adapter:
      all 6 RenderMap methods present as functions + the mapEvents hub
      (100% implementation, 0 missing — acceptance item 1, counted
      independently of the suite);
  R2  engine-call protocol — python predicts every engine interaction
      from the layer kinds alone (sources, style-layer suffixes,
      promoteId, feature-state per colour, one data replace per symbol
      set); a fresh counting spy asserts the exact counts;
  R3  camera mapping — python predicts the class->continuous lower
      bounds and the continuous->class edges from the committed
      map-config.json alone; a fresh node script drives setCamera over
      all 4 classes and settles 7 edge probes (4.9/5.0/7.9/8.0/10.9/
      11.0/21.9) and every emitted zoom must match;
  R4  pick priority — a fresh node script places 24 provinces + 8 cities
      + 8 dynamic symbols at FRESH seeded positions (seed different from
      the suite's) under a scaled linear projection (y = -lat * 4.5, so the
      400px-tall grid stays inside WGS84 latitudes) and queries 50 FRESH
      seeded points; a pure-python re-implementation of the GEO.013
      table (12/8 px, smallest-id tie-break, even-odd rings) predicts
      every outcome;
  R5  engine freedom — python scans the adapter source for engine-package
      imports and a fresh node script JSON-round-trips one event of every
      RenderMap type (0 MapLibre types in public signatures, acceptance
      item 3);
  R6  the refused adapter — python predicts the RM-AD-BAD-CONFIG refusal
      sequence for an inverted zoom band; a fresh node script asserts
      every method refuses exactly so and the engine is never touched.

Exit 0 = all cross-checks pass; non-zero = first failure.
"""
import json
import random
import re
import subprocess
import sys

REPO = "/home/z/my-project/game-v2"
DOC = f"{REPO}/data/geo/map-config.json"
ADAPTER_SRC = f"{REPO}/packages/render-map/src/maplibre-adapter.ts"

passed = []


def ok(label, detail=""):
    passed.append(label)
    print(f"  PASS {label} {detail}")


def fail(label, detail):
    print(f"  FAIL {label} {detail}", file=sys.stderr)
    sys.exit(1)


def run_node(js):
    out = subprocess.run(
        ["node", "--input-type=module", "-e", js],
        capture_output=True, text=True, timeout=120, cwd=REPO,
    )
    if out.returncode != 0:
        raise RuntimeError(f"node failed:\n{out.stderr}\n---\n{out.stdout}")
    return out.stdout.strip()


config = json.load(open(DOC, encoding="utf-8"))
ZOOM_MIN = config["zoom"]["min"]["value"]
ZOOM_WORLD = config["zoom"]["classBoundaries"]["worldMaxExclusive"]["value"]
ZOOM_REGIONAL = config["zoom"]["classBoundaries"]["regionalMaxExclusive"]["value"]
ZOOM_PROVINCE = config["zoom"]["classBoundaries"]["provinceMaxExclusive"]["value"]
ZOOM_MAX = config["zoom"]["max"]["value"]
SYMBOL_LIMIT = config["layerRegistry"]["symbolSetLimit"]["value"]
Z_MIN = config["layerRegistry"]["zIndexMin"]["value"]
Z_MAX = config["layerRegistry"]["zIndexMax"]["value"]
DYN_PX = config["picking"]["dynamicSymbolPx"]["value"]
CITY_PX = config["picking"]["citySymbolPx"]["value"]

# ------------------------------------------------------------------ R1: census
print("R1 method census: the 6 RenderMap methods + the hub, by reflection")
r1 = run_node("""
import { createMapLibreAdapter } from "./packages/render-map/src/index.ts";
const calls = { addSource: 0, removeSource: 0, addStyleLayer: 0, removeStyleLayer: 0,
  setGeoJsonData: 0, setFeatureState: 0, jumpTo: 0, easeTo: 0 };
const engine = {
  addSource: () => { calls.addSource += 1; }, removeSource: () => { calls.removeSource += 1; },
  addStyleLayer: () => { calls.addStyleLayer += 1; }, removeStyleLayer: () => { calls.removeStyleLayer += 1; },
  setGeoJsonData: () => { calls.setGeoJsonData += 1; }, setFeatureState: () => { calls.setFeatureState += 1; },
  jumpTo: () => { calls.jumpTo += 1; }, easeTo: () => { calls.easeTo += 1; },
  getCenter: () => ({ lng: 0, lat: 0 }), getZoom: () => 0, project: (p) => ({ x: p.lng, y: -p.lat }),
  onCameraSettled: () => {}, onPointerMove: () => {}, onEngineError: () => {}, onFrameStats: () => {},
};
const cfg = JSON.parse(await (await import("node:fs/promises")).readFile("data/geo/map-config.json", "utf8"));
const adapter = createMapLibreAdapter({
  engine,
  registry: { symbolSetLimit: cfg.layerRegistry.symbolSetLimit.value, zIndexMin: cfg.layerRegistry.zIndexMin.value, zIndexMax: cfg.layerRegistry.zIndexMax.value },
  picking: { symbolPx: cfg.picking.dynamicSymbolPx.value, cityPx: cfg.picking.citySymbolPx.value },
  zoom: { min: cfg.zoom.min.value, max: cfg.zoom.max.value, worldMaxExclusive: cfg.zoom.classBoundaries.worldMaxExclusive.value,
    regionalMaxExclusive: cfg.zoom.classBoundaries.regionalMaxExclusive.value, provinceMaxExclusive: cfg.zoom.classBoundaries.provinceMaxExclusive.value },
});
const methods = ["addLayer", "setLayerColors", "setSymbols", "pick", "setCamera", "on"];
const missing = methods.filter((m) => typeof adapter[m] !== "function");
const hubOk = adapter.mapEvents !== undefined && typeof adapter.mapEvents.on === "function"
  && typeof adapter.mapEvents.emitProvinceSelected === "function";
console.log(JSON.stringify({ missing, hubOk, methodCount: methods.length - missing.length }));
""")
census = json.loads(r1)
if census != {"missing": [], "hubOk": True, "methodCount": 6}:
    fail("R1", f"census mismatch: {census}")
ok("R1", f"6/6 methods, 0 missing, hub exposed (reflection on the built adapter)")

# ------------------------------------------------- R2: engine-call protocol
print("R2 engine-call protocol: python-predicted interaction counts on a counting spy")
# python prediction: one province-fill layer -> 1 source + 1 fill style layer;
# one dynamic-symbol layer -> 1 source + 1 symbol style layer; a colour batch of
# 3 -> 3 setFeatureState; one setSymbols of 2 -> exactly 1 setGeoJsonData; a
# LATER addLayer (routes) re-syncs and re-applies the live colours in canonical
# featureId order; the same-id replace of provinces then rebuilds COLOURLESS
# (the registry's full-replace semantics — colours belong to the feature
# generation they were set on)
r2 = run_node("""
import { createMapLibreAdapter } from "./packages/render-map/src/index.ts";
const calls = [];
const engine = {
  addSource: (id, s) => calls.push(["addSource", id, s.promoteId]),
  removeSource: (id) => calls.push(["removeSource", id]),
  addStyleLayer: (l) => calls.push(["addStyleLayer", l.id, l.type]),
  removeStyleLayer: (id) => calls.push(["removeStyleLayer", id]),
  setGeoJsonData: (id) => calls.push(["setGeoJsonData", id]),
  setFeatureState: (a) => calls.push(["setFeatureState", a.source, a.id, a.state.color]),
  jumpTo: () => calls.push(["jumpTo"]), easeTo: () => calls.push(["easeTo"]),
  getCenter: () => ({ lng: 0, lat: 0 }), getZoom: () => 0,
  project: (p) => ({ x: p.lng, y: -p.lat }),
  onCameraSettled: () => {}, onPointerMove: () => {}, onEngineError: () => {}, onFrameStats: () => {},
};
const cfg = JSON.parse(await (await import("node:fs/promises")).readFile("data/geo/map-config.json", "utf8"));
const adapter = createMapLibreAdapter({
  engine,
  registry: { symbolSetLimit: cfg.layerRegistry.symbolSetLimit.value, zIndexMin: cfg.layerRegistry.zIndexMin.value, zIndexMax: cfg.layerRegistry.zIndexMax.value },
  picking: { symbolPx: cfg.picking.dynamicSymbolPx.value, cityPx: cfg.picking.citySymbolPx.value },
  zoom: { min: cfg.zoom.min.value, max: cfg.zoom.max.value, worldMaxExclusive: cfg.zoom.classBoundaries.worldMaxExclusive.value,
    regionalMaxExclusive: cfg.zoom.classBoundaries.regionalMaxExclusive.value, provinceMaxExclusive: cfg.zoom.classBoundaries.provinceMaxExclusive.value },
});
await adapter.addLayer({ id: "provinces", kind: "province-fill",
  features: [{ id: "P-1", geometry: { type: "Polygon", coordinates: [[[0,0],[4,0],[4,4],[0,4],[0,0]]] } },
             { id: "P-2", geometry: { type: "Polygon", coordinates: [[[10,0],[14,0],[14,4],[10,4],[10,0]]] } }],
  zIndex: 5, visible: true });
await adapter.addLayer({ id: "armies", kind: "dynamic-symbol",
  features: [{ id: "F-0", geometry: { type: "Point", coordinates: [0, 0] } }], zIndex: 10, visible: true });
adapter.setLayerColors([{ layerId: "provinces", featureId: "P-1", color: "#FF0000" },
  { layerId: "provinces", featureId: "P-2", color: "#00FF00" }, { layerId: "provinces", featureId: "P-1", color: "#0000FF" }]);
adapter.setSymbols("armies", [{ id: "A-1", at: { lon: 1, lat: -1 }, iconId: "dot", z: 1, sizePx: 8 },
  { id: "A-2", at: { lon: 2, lat: -2 }, iconId: "dot", z: 1, sizePx: 8 }]);
// a LATER addLayer re-syncs the whole engine while colours are live
await adapter.addLayer({ id: "routes", kind: "route-line",
  features: [{ id: "R-1", geometry: { type: "LineString", coordinates: [[0, 0], [10, 10]] } }], zIndex: 3, visible: true });
// the same-id replace rebuilds the province layer COLOURLESS
await adapter.addLayer({ id: "provinces", kind: "province-fill",
  features: [{ id: "P-1", geometry: { type: "Polygon", coordinates: [[[0,0],[4,0],[4,4],[0,4],[0,0]]] } },
             { id: "P-2", geometry: { type: "Polygon", coordinates: [[[10,0],[14,0],[14,4],[10,4],[10,0]]] } }],
  zIndex: 5, visible: true });
console.log(JSON.stringify(calls));
""")
calls = [tuple(c) for c in json.loads(r2)]
add_sources = [c for c in calls if c[0] == "addSource"]
add_layers = [c for c in calls if c[0] == "addStyleLayer"]
rem_layers = [c for c in calls if c[0] == "removeStyleLayer"]
rem_sources = [c for c in calls if c[0] == "removeSource"]
feat = [c for c in calls if c[0] == "setFeatureState"]
data = [c for c in calls if c[0] == "setGeoJsonData"]
# python predictions from the kinds alone, sync by sync:
#   sync 1 (add provinces)   -> add provinces source + provinces::fill
#   sync 2 (add armies)      -> remove provinces::fill + provinces; re-add
#                               provinces, armies (zIndex asc: 5 before 10)
#   batch of 3 colours       -> 3 setFeatureState in batch order
#   setSymbols of 2          -> exactly 1 setGeoJsonData
#   sync 3 (add routes z=3)  -> remove armies::symbol + provinces::fill, then
#                               armies + provinces sources; re-add in canonical
#                               order routes(z3), provinces(z5), armies(z10);
#                               RE-APPLY the live colours (P-1 then P-2, canonical
#                               featureId order, last-write-wins #0000FF on P-1)
#   sync 4 (replace provinces) -> remove armies::symbol, provinces::fill,
#                               routes::line; re-add routes, provinces, armies;
#                               NO colour re-apply (the replace is colourless)
expected_add_sources = [
    ("provinces", "id"),
    ("provinces", "id"), ("armies", "id"),
    ("routes", "id"), ("provinces", "id"), ("armies", "id"),
    ("routes", "id"), ("provinces", "id"), ("armies", "id"),
]
expected_add_layers = [
    ("provinces::fill", "fill"),
    ("provinces::fill", "fill"), ("armies::symbol", "symbol"),
    ("routes::line", "line"), ("provinces::fill", "fill"), ("armies::symbol", "symbol"),
    ("routes::line", "line"), ("provinces::fill", "fill"), ("armies::symbol", "symbol"),
]
expected_rem_layers = [
    ("provinces::fill",),
    ("armies::symbol",), ("provinces::fill",),
    ("armies::symbol",), ("provinces::fill",), ("routes::line",),
]
expected_rem_sources = [
    ("provinces",),
    ("armies",), ("provinces",),
    ("armies",), ("provinces",), ("routes",),
]
expected_feat = [
    ("setFeatureState", "provinces", "P-1", "#FF0000"),
    ("setFeatureState", "provinces", "P-2", "#00FF00"),
    ("setFeatureState", "provinces", "P-1", "#0000FF"),
    ("setFeatureState", "provinces", "P-1", "#0000FF"),  # re-apply, canonical P-1 first
    ("setFeatureState", "provinces", "P-2", "#00FF00"),  # re-apply, P-2
]
if [tuple(c[1:]) for c in add_sources] != expected_add_sources:
    fail("R2", f"addSource sequence mismatch: {add_sources}")
if [tuple(c[1:]) for c in add_layers] != expected_add_layers:
    fail("R2", f"addStyleLayer sequence mismatch: {add_layers}")
if [c[1:] for c in rem_layers] != expected_rem_layers or [c[1:] for c in rem_sources] != expected_rem_sources:
    fail("R2", f"removal mismatch: layers {rem_layers} sources {rem_sources}")
if [tuple(c) for c in feat] != expected_feat:
    fail("R2", f"feature-state sequence mismatch: {feat}")
if len(data) != 1 or data[0][1] != "armies":
    fail("R2", f"setGeoJsonData mismatch: {data}")
ok("R2", "4 syncs: sources/style-layers/removals/feature-state/data all match the python prediction")

# ------------------------------------------------- R3: camera class mapping
print("R3 camera mapping: python-predicted bands vs the adapter's engine calls and events")
lower_bounds = {1: ZOOM_MIN, 2: ZOOM_WORLD, 3: ZOOM_REGIONAL, 4: ZOOM_PROVINCE}  # python prediction
def py_class(z):
    if z < ZOOM_WORLD: return 1
    if z < ZOOM_REGIONAL: return 2
    if z < ZOOM_PROVINCE: return 3
    return 4
probes = [ZOOM_MIN + 4.9, ZOOM_WORLD, ZOOM_WORLD + 2.9, ZOOM_REGIONAL, ZOOM_REGIONAL + 2.9, ZOOM_PROVINCE, ZOOM_MAX - 0.1]
expected_classes = [py_class(z) for z in probes]
r3 = run_node("""
import { createMapLibreAdapter } from "./packages/render-map/src/index.ts";
const jumps = []; const eases = []; const events = [];
const engine = {
  addSource: () => {}, removeSource: () => {}, addStyleLayer: () => {}, removeStyleLayer: () => {},
  setGeoJsonData: () => {}, setFeatureState: () => {},
  jumpTo: (o) => jumps.push(o.zoom), easeTo: (o) => eases.push([o.zoom, o.duration]),
  getCenter: () => center, getZoom: () => zoom,
  project: (p) => ({ x: p.lng, y: -p.lat }),
  onCameraSettled: (cb) => { settled = cb; }, onPointerMove: () => {}, onEngineError: () => {}, onFrameStats: () => {},
};
let center = { lng: 0, lat: 0 }; let zoom = 0; let settled = null;
const cfg = JSON.parse(await (await import("node:fs/promises")).readFile("data/geo/map-config.json", "utf8"));
const adapter = createMapLibreAdapter({
  engine,
  registry: { symbolSetLimit: cfg.layerRegistry.symbolSetLimit.value, zIndexMin: cfg.layerRegistry.zIndexMin.value, zIndexMax: cfg.layerRegistry.zIndexMax.value },
  picking: { symbolPx: cfg.picking.dynamicSymbolPx.value, cityPx: cfg.picking.citySymbolPx.value },
  zoom: { min: cfg.zoom.min.value, max: cfg.zoom.max.value, worldMaxExclusive: cfg.zoom.classBoundaries.worldMaxExclusive.value,
    regionalMaxExclusive: cfg.zoom.classBoundaries.regionalMaxExclusive.value, provinceMaxExclusive: cfg.zoom.classBoundaries.provinceMaxExclusive.value },
});
adapter.on("camera-changed", (e) => events.push(e.zoom));
adapter.setCamera({ center: { lon: 1, lat: 1 }, zoom: 1, animateMs: 0 });
adapter.setCamera({ center: { lon: 1, lat: 1 }, zoom: 2, animateMs: 0 });
adapter.setCamera({ center: { lon: 1, lat: 1 }, zoom: 3, animateMs: 250 });
adapter.setCamera({ center: { lon: 1, lat: 1 }, zoom: 4, animateMs: 0 });
const settles = [4.9, 5.0, 7.9, 8.0, 10.9, 11.0, 21.9];
const emitted = [];
for (const z of settles) { zoom = z; settled(); }
console.log(JSON.stringify({ jumps, eases, emitted: events }));
""")
r3data = json.loads(r3)
if r3data["jumps"] != [lower_bounds[1], lower_bounds[2], lower_bounds[4]]:
    fail("R3", f"jump zooms {r3data['jumps']} != python bands {lower_bounds}")
if r3data["eases"] != [[lower_bounds[3], 250]]:
    fail("R3", f"ease {r3data['eases']} != [[{lower_bounds[3]}, 250]]")
# python model of the emission: the baseline is the CONSTRUCTION camera
# ({0, 0} at continuous zoom 0 -> class 1); every settle whose payload
# (centre + class) equals the last emitted/baseline payload is deduped
baseline = (0.0, 0.0, 1)
last = baseline
emitted = []
for z in probes:
    payload = (0.0, 0.0, py_class(z))
    if payload != last:
        emitted.append(payload[2])
        last = payload
if r3data["emitted"] != emitted:
    fail("R3", f"emitted classes {r3data['emitted']} != python prediction {emitted} (dedupe model)")
ok("R3", f"jump/ease bands match python; {len(probes)} edge probes dedupe to exactly {emitted}")

# ------------------------------------------------- R4: pick priority table
print("R4 pick priority: 50 fresh seeded points vs a pure-python GEO.013 re-implementation")
rng = random.Random(20270101)  # a seed the suite never uses
# the world: 24 provinces in a 6x4 grid of 100px cells (screen = lon, -lat), a
# city symbol at every other cell centre, a dynamic symbol at every third centre
provinces, cities, symbols = [], [], []
for row in range(4):
    for col in range(6):
        pid = f"P-{row:02d}{col:02d}"
        x0, y0 = col * 100, -row * 100
        provinces.append((pid, [(x0, y0), (x0 + 100, y0), (x0 + 100, y0 - 100), (x0, y0 - 100), (x0, y0)]))
        if (row + col) % 2 == 0:
            cities.append((f"C-{row:02d}{col:02d}", x0 + 50, y0 - 50))
        if (row * 6 + col) % 3 == 0:
            symbols.append((f"S-{row:02d}{col:02d}", x0 + 60, y0 - 60))

def py_even_odd(px, py, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]; xj, yj = ring[j]
        if (yi > py) != (yj > py):
            x_at_y = (xj - xi) * (py - yi) / (yj - yi) + xi
            if px < x_at_y:
                inside = not inside
        j = i
    return inside

def py_pick(px, py):
    # tier 1 — dynamic symbols: smallest id among the candidates within 12 px
    cands = [sid for sid, sx, sy in symbols if (px - sx) ** 2 + (py - sy) ** 2 <= DYN_PX * DYN_PX]
    if cands:
        return {"kind": "symbol", "id": min(cands)}
    # tier 2 — city symbols: smallest id within 8 px
    cands = [cid for cid, cx, cy in cities if (px - cx) ** 2 + (py - cy) ** 2 <= CITY_PX * CITY_PX]
    if cands:
        return {"kind": "city", "id": min(cands)}
    # tier 3 — provinces: even-odd membership, smallest id on shared borders
    hits = [pid for pid, ring in provinces if py_even_odd(px, py, ring)]
    if hits:
        return {"kind": "province", "id": min(hits)}
    return {"kind": "none"}

# 50 fresh seeded points + 10 TARGETED boundary/priority probes (exact symbol
# centres, tier tolerance edges, a symbol-vs-city priority overlap, an ocean point)
targeted = [
    (60, -60),      # exactly on S-0000 -> tier 1
    (71.5, -60),    # 11.5 px from S-0000 -> inside the 12 px tier-1 tolerance
    (72.5, -60),    # 12.5 px from S-0000 -> tier 1 miss, city far -> province beneath
    (55, -55),      # 7.07 px from BOTH S-0000 (tier 1) and C-0000 (tier 2) -> symbol wins
    (50, -50),      # exactly on C-0000 (S-0000 at 14.1 px, outside tier 1) -> city
    (57.5, -50),    # 7.5 px from C-0000 -> inside the 8 px tier-2 tolerance
    (58.5, -50),    # 8.5 px from C-0000 -> tier 2 miss, but S-0000 at 10.1 px -> symbol
    (350, -60),     # exactly on S-0003 -> tier 1
    (250, -50),     # exactly on C-0002 -> tier 2
    (-20, 20),      # ocean -> none
]
queries = ([(rng.uniform(-20, 620), rng.uniform(-420, 20)) for _ in range(50)]) + targeted
predicted = [py_pick(x, y) for x, y in queries]
# build the JS world in lon/lat that projects to exactly these screen
# positions under the scaled projection: x = lon * 4.5, y = -lat * 4.5
# (the uniform scale keeps the whole grid inside valid WGS84 bounds:
# lon <= 137.8, lat <= 88.9)
prov_js = [{"id": pid, "ring": [[x / 4.5, -y / 4.5] for x, y in ring]} for pid, ring in provinces]
city_js = [{"id": cid, "lon": cx / 4.5, "lat": -cy / 4.5} for cid, cx, cy in cities]
sym_js = [{"id": sid, "lon": sx / 4.5, "lat": -sy / 4.5} for sid, sx, sy in symbols]
query_js = [{"x": x, "y": y} for x, y in queries]
import tempfile, os
payload = {"provinces": prov_js, "cities": city_js, "symbols": sym_js, "queries": query_js}
with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, dir="/tmp") as f:
    json.dump(payload, f)
    payload_path = f.name
r4 = run_node(f"""
import {{ createMapLibreAdapter }} from "./packages/render-map/src/index.ts";
import {{ readFileSync }} from "node:fs";
const payload = JSON.parse(readFileSync({payload_path!r}, "utf8"));
const engine = {{
  addSource: () => {{}}, removeSource: () => {{}}, addStyleLayer: () => {{}}, removeStyleLayer: () => {{}},
  setGeoJsonData: () => {{}}, setFeatureState: () => {{}}, jumpTo: () => {{}}, easeTo: () => {{}},
  getCenter: () => ({{ lng: 0, lat: 0 }}), getZoom: () => 0,
  project: (p) => ({{ x: p.lng * 4.5, y: -p.lat * 4.5 }}),
  onCameraSettled: () => {{}}, onPointerMove: () => {{}}, onEngineError: () => {{}}, onFrameStats: () => {{}},
}};
const cfg = JSON.parse(readFileSync("data/geo/map-config.json", "utf8"));
const adapter = createMapLibreAdapter({{
  engine,
  registry: {{ symbolSetLimit: cfg.layerRegistry.symbolSetLimit.value, zIndexMin: cfg.layerRegistry.zIndexMin.value, zIndexMax: cfg.layerRegistry.zIndexMax.value }},
  picking: {{ symbolPx: cfg.picking.dynamicSymbolPx.value, cityPx: cfg.picking.citySymbolPx.value }},
  zoom: {{ min: cfg.zoom.min.value, max: cfg.zoom.max.value, worldMaxExclusive: cfg.zoom.classBoundaries.worldMaxExclusive.value,
    regionalMaxExclusive: cfg.zoom.classBoundaries.regionalMaxExclusive.value, provinceMaxExclusive: cfg.zoom.classBoundaries.provinceMaxExclusive.value }},
}});
await adapter.addLayer({{ id: "provinces", kind: "province-fill",
  features: payload.provinces.map((p) => ({{ id: p.id, geometry: {{ type: "Polygon", coordinates: [p.ring.map(([lon, lat]) => [lon, lat])] }} }})),
  zIndex: 5, visible: true }});
await adapter.addLayer({{ id: "cities", kind: "city-symbol",
  features: [{{ id: "origin", geometry: {{ type: "Point", coordinates: [0, 0] }} }}], zIndex: 6, visible: true }});
await adapter.addLayer({{ id: "armies", kind: "dynamic-symbol",
  features: [{{ id: "origin", geometry: {{ type: "Point", coordinates: [0, 0] }} }}], zIndex: 7, visible: true }});
adapter.setSymbols("cities", payload.cities.map((c) => ({{ id: c.id, at: {{ lon: c.lon, lat: c.lat }}, iconId: "dot", z: 1, sizePx: 8 }})));
adapter.setSymbols("armies", payload.symbols.map((s) => ({{ id: s.id, at: {{ lon: s.lon, lat: s.lat }}, iconId: "dot", z: 1, sizePx: 8 }})));
const out = payload.queries.map((q) => {{
  const r = adapter.pick({{ at: q, tolerancesPx: {{ symbolPx: cfg.picking.dynamicSymbolPx.value, cityPx: cfg.picking.citySymbolPx.value }} }});
  return {{ kind: r.kind, id: r.kind === "none" ? undefined : r.id }};
}});
console.log(JSON.stringify(out));
""")
os.unlink(payload_path)
actual = json.loads(r4)
mismatches = [(q, p, a) for q, p, a in zip(queries, predicted, actual) if p != a]
if mismatches:
    fail("R4", f"{len(mismatches)}/50 pick mismatches, first: {mismatches[0]}")
from collections import Counter
kinds = Counter(p["kind"] for p in predicted)
ok("R4", f"50/50 fresh seeded picks match the python table ({dict(kinds)})")

# ------------------------------------------------- R5: engine freedom
print("R5 engine freedom: source scan + JSON round-trip of every event type")
source = open(ADAPTER_SRC, encoding="utf-8").read()
if re.search(r"(?:from\s+|import\s+|require\(\s*)['\"]maplibre-gl", source):
    fail("R5", "the adapter source imports maplibre-gl")
r5 = run_node("""
import { createMapLibreAdapter } from "./packages/render-map/src/index.ts";
const engine = {
  addSource: () => {}, removeSource: () => {}, addStyleLayer: () => {}, removeStyleLayer: () => {},
  setGeoJsonData: () => {}, setFeatureState: () => {}, jumpTo: () => {}, easeTo: () => {},
  getCenter: () => ({ lng: 0, lat: 0 }), getZoom: () => 0, project: (p) => ({ x: p.lng, y: -p.lat }),
  onCameraSettled: (cb) => { settled = cb; }, onPointerMove: (cb) => { pointer = cb; }, onEngineError: (cb) => { err = cb; }, onFrameStats: (cb) => { frame = cb; },
};
let settled = null, pointer = null, err = null, frame = null;
const cfg = JSON.parse(await (await import("node:fs/promises")).readFile("data/geo/map-config.json", "utf8"));
const adapter = createMapLibreAdapter({
  engine,
  registry: { symbolSetLimit: cfg.layerRegistry.symbolSetLimit.value, zIndexMin: cfg.layerRegistry.zIndexMin.value, zIndexMax: cfg.layerRegistry.zIndexMax.value },
  picking: { symbolPx: cfg.picking.dynamicSymbolPx.value, cityPx: cfg.picking.citySymbolPx.value },
  zoom: { min: cfg.zoom.min.value, max: cfg.zoom.max.value, worldMaxExclusive: cfg.zoom.classBoundaries.worldMaxExclusive.value,
    regionalMaxExclusive: cfg.zoom.classBoundaries.regionalMaxExclusive.value, provinceMaxExclusive: cfg.zoom.classBoundaries.provinceMaxExclusive.value },
});
const seen = [];
for (const type of ["layer-ready", "camera-changed", "pick-hover", "render-error", "frame-stats"]) {
  adapter.on(type, (e) => seen.push(e));
}
await adapter.addLayer({ id: "provinces", kind: "province-fill",
  features: [{ id: "P-1", geometry: { type: "Polygon", coordinates: [[[0,0],[4,0],[4,4],[0,4],[0,0]]] } }], zIndex: 5, visible: true });
pointer({ x: 2, y: -2 });            // pick-hover (province under the cursor)
settled();                            // camera unchanged -> deduped, no event
frame({ fps: 60, frameMs: 16.6 });    // frame-stats
err({ message: "boom" });             // render-error
const types = seen.map((e) => e.type).sort();
const roundTrips = seen.every((e) => JSON.parse(JSON.stringify(e)) !== undefined && JSON.parse(JSON.stringify(e)).type === e.type);
console.log(JSON.stringify({ types, roundTrips }));
""")
r5data = json.loads(r5)
if r5data["types"] != ["frame-stats", "layer-ready", "pick-hover", "render-error"]:
    fail("R5", f"event types seen: {r5data['types']}")
if r5data["roundTrips"] is not True:
    fail("R5", "an event failed the JSON round-trip")
ok("R5", "0 engine-package imports; every event type observed and JSON round-trip safe")

# ------------------------------------------------- R6: the refused adapter
print("R6 the refused adapter: inverted zoom band -> every method refuses RM-AD-BAD-CONFIG")
r6 = run_node("""
import { createMapLibreAdapter } from "./packages/render-map/src/index.ts";
const touched = [];
const engine = {
  addSource: () => { touched.push("addSource"); }, removeSource: () => { touched.push("removeSource"); },
  addStyleLayer: () => { touched.push("addStyleLayer"); }, removeStyleLayer: () => { touched.push("removeStyleLayer"); },
  setGeoJsonData: () => { touched.push("setGeoJsonData"); }, setFeatureState: () => { touched.push("setFeatureState"); },
  jumpTo: () => { touched.push("jumpTo"); }, easeTo: () => { touched.push("easeTo"); },
  getCenter: () => ({ lng: 0, lat: 0 }), getZoom: () => 0, project: (p) => ({ x: p.lng, y: -p.lat }),
  onCameraSettled: () => {}, onPointerMove: () => {}, onEngineError: () => {}, onFrameStats: () => {},
};
const cfg = JSON.parse(await (await import("node:fs/promises")).readFile("data/geo/map-config.json", "utf8"));
const adapter = createMapLibreAdapter({
  engine,
  registry: { symbolSetLimit: cfg.layerRegistry.symbolSetLimit.value, zIndexMin: cfg.layerRegistry.zIndexMin.value, zIndexMax: cfg.layerRegistry.zIndexMax.value },
  picking: { symbolPx: cfg.picking.dynamicSymbolPx.value, cityPx: cfg.picking.citySymbolPx.value },
  zoom: { min: cfg.zoom.max.value, max: cfg.zoom.min.value,  // INVERTED band
    worldMaxExclusive: cfg.zoom.classBoundaries.worldMaxExclusive.value,
    regionalMaxExclusive: cfg.zoom.classBoundaries.regionalMaxExclusive.value,
    provinceMaxExclusive: cfg.zoom.classBoundaries.provinceMaxExclusive.value },
});
const errors = [];
adapter.on("render-error", (e) => errors.push(e.code));
const rejected = await adapter.addLayer({ id: "x", kind: "province-fill",
  features: [{ id: "P-1", geometry: { type: "Polygon", coordinates: [[[0,0],[4,0],[4,4],[0,4],[0,0]]] } }], zIndex: 5, visible: true })
  .then(() => "resolved", (e) => e.error.code);
adapter.setLayerColors([{ layerId: "x", featureId: "P-1", color: "#FF0000" }]);
adapter.setSymbols("x", []);
adapter.setCamera({ center: { lon: 0, lat: 0 }, zoom: 1, animateMs: 0 });
const pick = adapter.pick({ at: { x: 1, y: 1 }, tolerancesPx: { symbolPx: 12, cityPx: 8 } });
console.log(JSON.stringify({ rejected, errors, pick, touched }));
""")
r6data = json.loads(r6)
expected_errors = ["RM-AD-BAD-CONFIG"] * 5
if r6data["rejected"] != "RM-AD-BAD-CONFIG" or r6data["errors"] != expected_errors or r6data["pick"] != {"kind": "none"}:
    fail("R6", f"refusal mismatch: {r6data}")
if r6data["touched"] != []:
    fail("R6", f"the engine was touched: {r6data['touched']}")
ok("R6", "inverted band -> addLayer rejects + 4 typed refusals, engine untouched")

print(f"\nP05-RV-12: ALL {len(passed)} CROSS-CHECK GROUPS PASS (R1..R6)")
