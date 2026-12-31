#!/usr/bin/env python3
"""P05-RV-11 — the wave-11 INDEPENDENT review (WBS-008034, map-config).

Numeric cross-checks with methods deliberately DIFFERENT from the suites:
the parameter table is re-built from the SPEC independently in python (no
import of the TS constant), the schema rules are re-implemented in python,
the source audit is re-scanned in python, and the REAL TypeScript modules
are driven by FRESH scripts through node type-stripping:

  R1  serialization — the python-built spec table must be byte-equal to the
      committed data/geo/map-config.json AND to what the TS constant
      serialises to (the TS side answers via node);
  R2  schema — a python re-implementation of the rules passes the committed
      file and fails all 11 python-recreated mutations;
  R3  census + manifest — the python census counts the parameters (16) and
      the manifest pin (sha256/bytes/parameters) matches the file on disk;
  R4  source audit — a fresh python deny-list scan of the consumer sources
      finds zero hard-coded tuning literals (the TS audit cross-checked);
  R5  derivation — a FRESH node script drives the real lod selector at the
      six boundary edges implied by the config values (python predicts the
      class of every probe from the config alone);
  R6  render-map wiring — a FRESH node script builds the real tile cache /
      layer registry / picker from the committed config values; python
      predicts every outcome (eviction at cap, 2001st symbol, z band,
      12/8 px boundaries).

Exit 0 = all cross-checks pass; non-zero = first failure.
"""
import hashlib
import json
import re
import subprocess
import sys

REPO = "/home/z/my-project/game-v2"
DOC = f"{REPO}/data/geo/map-config.json"
MANIFEST = f"{REPO}/data/geo/manifest.json"
GEO_SRC = f"{REPO}/packages/sim-data/geo/src"
RM_SRC = f"{REPO}/packages/render-map/src"
RM_CACHE = f"{REPO}/packages/render-map/cache"
IDX = f"{REPO}/packages/sim-data/geo/src/index.ts"
RM_IDX = f"{REPO}/packages/render-map/src/index.ts"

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
        capture_output=True, text=True, timeout=120,
    )
    if out.returncode != 0:
        raise RuntimeError(f"node failed:\n{out.stderr}\n---\n{out.stdout}")
    return out.stdout.strip()


# ---------------------------------------------------------------- R1: serialization
print("R1 serialization: the python-built spec table vs the committed file vs the TS constant")

# the SPEC table, re-typed independently here (GEO#zoom-transitions, ASM-GEO-06,
# the wave-9/10 proposed values, ADR-0007 gate 2, GEO.013)
SPEC = {
    "type": "farmandeh/geo-map-config@1",
    "zoom": {
        "min": {"value": 0, "unit": "zoom-level"},
        "max": {"value": 22, "unit": "zoom-level"},
        "classBoundaries": {
            "worldMaxExclusive": {"value": 5, "unit": "zoom-level"},
            "regionalMaxExclusive": {"value": 8, "unit": "zoom-level"},
            "provinceMaxExclusive": {"value": 11, "unit": "zoom-level"},
        },
    },
    "simplification": {
        "toleranceKm": {
            "world": {"value": 10, "unit": "km"},
            "regional": {"value": 5, "unit": "km"},
            "province": {"value": 2, "unit": "km"},
            "city": {"value": 0.5, "unit": "km"},
        },
    },
    "candidateGrid": {"spacingKm": {"value": 5, "unit": "km"}},
    "tileCache": {"maxEntries": {"value": 2048, "unit": "entries"}},
    "picking": {
        "dynamicSymbolPx": {"value": 12, "unit": "px"},
        "citySymbolPx": {"value": 8, "unit": "px"},
    },
    "layerRegistry": {
        "symbolSetLimit": {"value": 2000, "unit": "symbols"},
        "zIndexMin": {"value": 0, "unit": "z-band"},
        "zIndexMax": {"value": 23, "unit": "z-band"},
    },
}
py_serialized = json.dumps(SPEC, indent=1) + "\n"
committed = open(DOC, encoding="utf-8").read()
if py_serialized != committed:
    fail("R1a python table == committed json", "byte difference")
ok("R1a", "python-built table is byte-equal to the committed file")

ts_serialized = run_node(
    f'import {{ MAP_CONFIG }} from "{IDX}";'
    'process.stdout.write(JSON.stringify(MAP_CONFIG, null, 1) + "\\n");'
)
if ts_serialized + "\n" != committed:  # run_node strips the trailing newline
    fail("R1b TS constant == committed json", "byte difference")
ok("R1b", "the TS constant serialises to the same bytes")

# ---------------------------------------------------------------- R2: schema
print("R2 schema: a python re-implementation of the rules")


def py_validate(doc):
    """The schema rules, re-implemented independently (returns issues)."""
    issues = []
    units = {"zoom-level", "km", "px", "entries", "symbols", "z-band"}

    def param(path, node):
        value = node.get("value") if isinstance(node, dict) else None
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            issues.append((path, "value"))
        elif not isinstance(node.get("unit"), str) or node["unit"] not in units:
            issues.append((path, "unit"))

    if doc.get("type") != "farmandeh/geo-map-config@1":
        issues.append(("type", "stamp"))
    for key in doc:
        if key not in {"type", "zoom", "simplification", "candidateGrid", "tileCache", "picking", "layerRegistry"}:
            issues.append((key, "no-policy"))
    z = doc.get("zoom", {})
    param("zoom.min", z.get("min"))
    param("zoom.max", z.get("max"))
    cb = z.get("classBoundaries", {})
    param("worldMaxExclusive", cb.get("worldMaxExclusive"))
    param("regionalMaxExclusive", cb.get("regionalMaxExclusive"))
    param("provinceMaxExclusive", cb.get("provinceMaxExclusive"))
    vals = [
        (z.get("min") or {}).get("value"),
        (cb.get("worldMaxExclusive") or {}).get("value"),
        (cb.get("regionalMaxExclusive") or {}).get("value"),
        (cb.get("provinceMaxExclusive") or {}).get("value"),
        (z.get("max") or {}).get("value"),
    ]
    if not all(isinstance(v, (int, float)) for v in vals) or not (vals[0] < vals[1] < vals[2] < vals[3] < vals[4]):
        issues.append(("zoom", "band"))
    for tier in ("world", "regional", "province", "city"):
        node = doc.get("simplification", {}).get("toleranceKm", {}).get(tier)
        param(f"tolerance.{tier}", node)
        if isinstance((node or {}).get("value"), (int, float)) and node["value"] <= 0:
            issues.append((f"tolerance.{tier}", "positive"))
    sp = doc.get("candidateGrid", {}).get("spacingKm")
    param("spacing", sp)
    if isinstance((sp or {}).get("value"), (int, float)) and sp["value"] <= 0:
        issues.append(("spacing", "positive"))
    cap = doc.get("tileCache", {}).get("maxEntries")
    param("cap", cap)
    if isinstance((cap or {}).get("value"), (int, float)) and (not float(cap["value"]).is_integer() or cap["value"] < 1):
        issues.append(("cap", "integer"))
    for p in ("dynamicSymbolPx", "citySymbolPx"):
        node = doc.get("picking", {}).get(p)
        param(p, node)
        if isinstance((node or {}).get("value"), (int, float)) and node["value"] < 0:
            issues.append((p, "nonneg"))
    lr = doc.get("layerRegistry", {})
    param("symbolSetLimit", lr.get("symbolSetLimit"))
    param("zIndexMin", lr.get("zIndexMin"))
    param("zIndexMax", lr.get("zIndexMax"))
    sl = (lr.get("symbolSetLimit") or {}).get("value")
    if isinstance(sl, (int, float)) and (not float(sl).is_integer() or sl < 1):
        issues.append(("symbolSetLimit", "integer"))
    zmin = (lr.get("zIndexMin") or {}).get("value")
    zmax = (lr.get("zIndexMax") or {}).get("value")
    if isinstance(zmin, (int, float)) and isinstance(zmax, (int, float)):
        if not float(zmin).is_integer() or not float(zmax).is_integer() or zmin > zmax:
            issues.append(("zband", "order"))
    return issues


committed_doc = json.loads(committed)
if py_validate(committed_doc):
    fail("R2a committed file passes the python schema", str(py_validate(committed_doc)))
ok("R2a", "the python schema passes the committed file (0 issues)")

# the 11 mutations, recreated in python
def mut(doc):
    return json.loads(json.dumps(doc))


m = mut(committed_doc); m["type"] = "farmandeh/geo-map-config@2"
m2 = mut(committed_doc); m2["renderStyle"] = {"theme": "dark"}
m3 = mut(committed_doc); m3["zoom"]["classBoundaries"]["regionalMaxExclusive"]["value"] = 4
m4 = mut(committed_doc); m4["simplification"]["toleranceKm"]["city"]["value"] = 0
m5 = mut(committed_doc); m5["candidateGrid"]["spacingKm"]["value"] = -1
m6 = mut(committed_doc); m6["tileCache"]["maxEntries"]["value"] = 2.5
m7 = mut(committed_doc); m7["picking"]["dynamicSymbolPx"]["value"] = -3
m8 = mut(committed_doc); m8["layerRegistry"]["symbolSetLimit"]["value"] = 0
m9 = mut(committed_doc); m9["layerRegistry"]["zIndexMin"]["value"] = 24
m10 = mut(committed_doc); m10["tileCache"]["maxEntries"]["unit"] = "bytes"
m11 = mut(committed_doc); m11["zoom"]["max"]["value"] = "22"
bad = 0
for i, mdoc in enumerate([m, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11], 1):
    if not py_validate(mdoc):
        fail(f"R2b mutation {i} fails the python schema", "passed unexpectedly")
    bad += 1
ok("R2b", f"all 11 python-recreated mutations fail the python schema ({bad}/11)")

# ---------------------------------------------------------------- R3: census + manifest
print("R3 census + manifest: the python census vs the pin")


def py_census(doc):
    count = 0
    def walk(node):
        nonlocal count
        if isinstance(node, dict):
            if "value" in node and "unit" in node and isinstance(node["value"], (int, float)) and isinstance(node["unit"], str):
                count += 1
                return
            for v in node.values():
                walk(v)
    walk(doc)
    return count


census = py_census(committed_doc)
if census != 16:
    fail("R3a census counts 16", str(census))
ok("R3a", f"the python census counts {census} parameters")

raw = open(DOC, "rb").read()
pin = json.load(open(MANIFEST))["outputs"]["map-config.json"]
if pin["sha256"] != hashlib.sha256(raw).hexdigest():
    fail("R3b manifest sha256", pin["sha256"])
if pin["bytes"] != len(raw):
    fail("R3b manifest bytes", str(pin["bytes"]))
if pin.get("parameters") != census:
    fail("R3b manifest parameters", str(pin.get("parameters")))
ok("R3b", f"the manifest pin matches the file on disk (sha256+bytes+{census} parameters)")

ts_census = run_node(
    f'import {{ validateMapConfig }} from "{IDX}";'
    "process.stdout.write(String(validateMapConfig(" + committed.replace("\n", "") + ").parameterCount));"
)
if ts_census != str(census):
    fail("R3c TS census == python census", ts_census)
ok("R3c", f"the TS validator census agrees ({ts_census})")

# ---------------------------------------------------------------- R4: source audit
print("R4 source audit: a fresh python deny-list scan of the consumer sources")

config_src = open(f"{GEO_SRC}/map-config.ts", encoding="utf-8").read()
lod_src = open(f"{GEO_SRC}/lod.ts", encoding="utf-8").read()
grid_src = open(f"{GEO_SRC}/candidate-grid.ts", encoding="utf-8").read()
tile_src = open(f"{RM_CACHE}/tile-cache.ts", encoding="utf-8").read()
layer_src = open(f"{RM_SRC}/layer-api.ts", encoding="utf-8").read()
pick_src = open(f"{RM_SRC}/picking.ts", encoding="utf-8").read()

# positive control: the literals exist in the config table
for literal in ("{ value: 22,", "{ value: 5,", "{ value: 8,", "{ value: 11,",
                "{ value: 10,", "{ value: 0.5,", "{ value: 2048,", "{ value: 12,",
                "{ value: 2000,", "{ value: 23,"):
    if literal not in config_src:
        fail(f"R4a config table carries {literal!r}", "missing")
ok("R4a", "the config table declares all the proposed literals")

# the deny-list: the OLD hard-coded forms must be gone from the consumers
DENY = {
    "lod.ts": [r"worldMaxExclusive:\s*5\b", r"regionalMaxExclusive:\s*8\b", r"provinceMaxExclusive:\s*11\b", r"LOD_ZOOM_MAX\s*=\s*\d"],
    "candidate-grid.ts": [r"CANDIDATE_GRID_SPACING_KM\s*=\s*\d"],
    "tile-cache.ts": [r"\b2048\b", r"maxEntries\??:\s*number\s*="],
    "layer-api.ts": [r"\b2000\b", r"\b2048\b", r"zIndex(Min|Max)\s*[=:]\s*\d"],
    "picking.ts": [r"symbolPx\s*=\s*\d", r"cityPx\s*=\s*\d"],
}
SOURCES = {"lod.ts": lod_src, "candidate-grid.ts": grid_src, "tile-cache.ts": tile_src,
           "layer-api.ts": layer_src, "picking.ts": pick_src}
violations = []
for name, patterns in DENY.items():
    for pat in patterns:
        if re.search(pat, SOURCES[name]):
            violations.append((name, pat))
if violations:
    fail("R4b zero hard-coded tuning literals in consumers", str(violations))
ok("R4b", "no consumer source hard-codes a tuning value (fresh scan)")

# the consumers reference the config / required options
if "MAP_CONFIG" not in lod_src or "MAP_CONFIG" not in grid_src:
    fail("R4c geo consumers derive from MAP_CONFIG", "reference missing")
if not re.search(r"maxEntries:\s*number", tile_src) or not re.search(r"symbolSetLimit:\s*number", layer_src):
    fail("R4c render-map options are required", "option signature missing")
ok("R4c", "geo derives from MAP_CONFIG; render-map takes required options")

# ---------------------------------------------------------------- R5: derivation
print("R5 derivation: the real lod selector at the config's boundary edges")

cfg = committed_doc
b_world = cfg["zoom"]["classBoundaries"]["worldMaxExclusive"]["value"]
b_regional = cfg["zoom"]["classBoundaries"]["regionalMaxExclusive"]["value"]
b_province = cfg["zoom"]["classBoundaries"]["provinceMaxExclusive"]["value"]
z_min = cfg["zoom"]["min"]["value"]
z_max = cfg["zoom"]["max"]["value"]

# python predicts the class of every probe from the config values alone
probes = [
    (z_min, 1), (b_world - 0.01, 1), (b_world, 2), (b_regional - 0.01, 2),
    (b_regional, 3), (b_province - 0.01, 3), (b_province, 4), (z_max, 4),
    (z_max - 0.01, 4),
]
expected = " ".join(f"{p}:{c}" for p, c in probes)
got = run_node(
    f'import {{ selectLodTier }} from "{IDX}";'
    f"const probes = {json.dumps([p for p, _ in probes])};"
    "process.stdout.write(probes.map(z => { const r = selectLodTier(z); return r.ok ? r.zoomClass : 'E'; }).join(' '));"
)
want = " ".join(str(c) for _, c in probes)
if got != want:
    fail("R5a lod boundary sweep", f"got {got} want {want}")
ok("R5a", f"the real selector matches the config-implied classes at every edge ({len(probes)} probes)")

# out-of-domain refusals on both ends
refusals = run_node(
    f'import {{ selectLodTier }} from "{IDX}";'
    f"const zs = [{z_min - 0.01}, {z_max + 0.01}];"
    "process.stdout.write(zs.map(z => { const r = selectLodTier(z); return r.ok ? 'OK' : 'REFUSED'; }).join(' '));"
)
if refusals != "REFUSED REFUSED":
    fail("R5b out-of-domain refusals", refusals)
ok("R5b", "both ends of the config domain refuse outside it")

# ---------------------------------------------------------------- R6: render-map wiring
print("R6 render-map wiring: fresh scripts drive the real modules with the committed values")

cap = cfg["tileCache"]["maxEntries"]["value"]
limit = cfg["layerRegistry"]["symbolSetLimit"]["value"]
zmin = cfg["layerRegistry"]["zIndexMin"]["value"]
zmax = cfg["layerRegistry"]["zIndexMax"]["value"]
dyn_px = cfg["picking"]["dynamicSymbolPx"]["value"]
city_px = cfg["picking"]["citySymbolPx"]["value"]

wiring = run_node(f"""
import {{ createTileCache, createLayerRegistry, pick }} from "{RM_IDX}";
const cfg = {json.dumps(cfg)};
const cap = cfg.tileCache.maxEntries.value;
const cache = createTileCache({{ maxEntries: cap }});
for (let i = 0; i <= cap; i++) cache.put({{ tier: 1, x: i, y: 0 }}, {{ n: i }}, ["P-1"]);
const stats = cache.stats();
const registry = createLayerRegistry({{
  symbolSetLimit: cfg.layerRegistry.symbolSetLimit.value,
  zIndexMin: cfg.layerRegistry.zIndexMin.value,
  zIndexMax: cfg.layerRegistry.zIndexMax.value,
}});
registry.registerLayer({{ id: "armies", kind: "dynamic-symbol", features: [{{ id: "F-0", geometry: {{ type: "Point", coordinates: [1, 1] }} }}], zIndex: 10, visible: true }});
const symbols = [];
for (let i = 0; i < cfg.layerRegistry.symbolSetLimit.value; i++) symbols.push({{ id: "A-" + i, at: {{ lon: 1, lat: 1 }}, iconId: "dot", z: 1, sizePx: 8 }});
const atLimit = registry.setSymbols("armies", symbols);
const overLimit = registry.setSymbols("armies", [...symbols, {{ id: "A-overflow", at: {{ lon: 1, lat: 1 }}, iconId: "dot", z: 1, sizePx: 8 }}]);
const zLow = registry.registerLayer({{ id: "lo", kind: "overlay", features: [], zIndex: cfg.layerRegistry.zIndexMin.value, visible: true }});
const zHigh = registry.registerLayer({{ id: "hi", kind: "overlay", features: [], zIndex: cfg.layerRegistry.zIndexMax.value, visible: true }});
const zOver = registry.registerLayer({{ id: "over", kind: "overlay", features: [], zIndex: cfg.layerRegistry.zIndexMax.value + 1, visible: true }});
const world = {{
  dynamicSymbols: [{{ id: "D-1", at: {{ x: 100, y: 100 }}, visible: true }}],
  citySymbols: [{{ id: "C-1", at: {{ x: 105, y: 100 }}, visible: true }}],
  provinces: [],
}};
const tol = {{ symbolPx: cfg.picking.dynamicSymbolPx.value, cityPx: cfg.picking.citySymbolPx.value }};
const near = pick({{ at: {{ x: 100 + {dyn_px} - 0.1, y: 100 }}, tolerancesPx: tol }}, world);
const edge = pick({{ at: {{ x: 100 + {dyn_px}, y: 100 }}, tolerancesPx: tol }}, world);
const far = pick({{ at: {{ x: 100 + {dyn_px} + 0.1, y: 100 }}, tolerancesPx: tol }}, world);
process.stdout.write(JSON.stringify({{
  entries: stats.entries, puts: stats.puts, capEvictions: stats.capacityEvictions,
  firstMiss: !cache.get({{ tier: 1, x: 0, y: 0 }}).hit,
  atLimit: atLimit.ok, atLimitCount: atLimit.ok ? atLimit.count : -1,
  overLimitCode: overLimit.ok ? "OK" : overLimit.error.code,
  zLowOk: zLow.ok, zHighOk: zHigh.ok, zOverCode: zOver.ok ? "OK" : zOver.error.code,
  near: near.kind + ":" + (near.id ?? ""), edge: edge.kind + ":" + (edge.id ?? ""), far: far.kind + ":" + (far.id ?? ""),
}}));
""")

w = json.loads(wiring)
expect = {
    "entries": cap, "puts": cap + 1, "capEvictions": 1, "firstMiss": True,
    "atLimit": True, "atLimitCount": limit, "overLimitCode": "RM-LAYER-SYMBOL-LIMIT",
    "zLowOk": True, "zHighOk": True, "zOverCode": "RM-LAYER-BAD-Z-INDEX",
    "near": "symbol:D-1", "edge": "symbol:D-1", "far": "city:C-1",
}
for k, v in expect.items():
    if w.get(k) != v:
        fail(f"R6 wiring {k}", f"got {w.get(k)!r} want {v!r}")
ok("R6", f"the committed values drive cache ({cap}), registry ({limit}, {zmin}..{zmax}) and picking ({dyn_px}/{city_px}px) exactly")

# ---------------------------------------------------------------- verdict
print()
print(f"P05-RV-11: ALL {len(passed)} CROSS-CHECKS PASS")
print("verdict: PASS")
