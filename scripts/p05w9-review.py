#!/usr/bin/env python3
"""P05-RV-9 — the wave-9 INDEPENDENT review (WBS-008053/008029/008054).

Numeric cross-checks with methods deliberately DIFFERENT from the suites:

  R1  sampling point queries — 30 FRESH seeded coordinates (different seed)
      re-queried through a test-independent tile reader (python struct +
      zlib + direct cell offset, no sampler code) on the committed
      land-cover tiles;
  R2  province aggregates — 5 provinces re-aggregated with a hand-rolled
      even-odd membership + direct tile reads; every class within 1%;
  R3  candidate grid — 40 FRESH adjacent pairs on 3 provinces NOT in the
      suite's set, re-measured with a pure-python haversine (not the
      package's Vincenty) against the 5 km +/- 5% band;
  R4  lazy-cache identity — 500 repeated queries return identical lists;
      degenerate provinces refused with the typed codes;
  R5  districts decision — an independent json walk of the committed
      record (licence status on every candidate, exactly one fallback,
      the procedural URB baseline, 2+ external source classes);
  R6  the committed districts JSON byte-equal to the TS constant export.

Exit 0 = all cross-checks pass; non-zero = first failure.
"""
import json
import math
import os
import struct
import subprocess
import sys
import zlib

REPO = "/home/z/my-project/game-v2"
GEO = os.path.join(REPO, "data", "geo")
TILE = 600

passed = []


def ok(label, detail=""):
    passed.append(label)
    print(f"  PASS {label} {detail}")


def fail(label, detail):
    print(f"  FAIL {label} {detail}", file=sys.stderr)
    sys.exit(1)


# ---- R1: 30 fresh sampling coordinates vs an independent tile reader --------
print("R1 — sampling point queries (30 fresh coordinates, independent reader)")
lc_man = json.load(open(os.path.join(GEO, "landcover", "manifest.json")))
ledger = {t["id"]: t for t in lc_man["tiles"]}
tiles = [t for t in lc_man["tiles"]]


def read_cell(tile_row, path, row, col):
    blob = open(path, "rb").read()
    magic = blob[:4]
    assert magic == b"GCL1", magic
    w = struct.unpack("<H", blob[10:12])[0]
    body = zlib.decompress(blob[20:])
    off = (row % TILE) * w + (col % TILE)
    return body[off]


def py_query(lon, lat):
    col = int((lon + 180.0) * 120)
    row = int((90.0 - lat) * 120)
    tid = f"r{row // TILE:02d}c{col // TILE:02d}"
    t = ledger.get(tid)
    if t is None:
        return ("outside-extent", None)  # ocean tile
    v = read_cell(t, os.path.join(GEO, "landcover", t["file"]), row, col)
    if v == 0:
        return ("outside-extent", None)
    return ("known", int(v))


# fresh seed + fresh coordinate derivation (different from the suite's xorshift)
s = 987654321
hits = 0
for i in range(30):
    s = (1103515245 * s + 12345) % (2 ** 31)
    t = tiles[s % len(tiles)]
    s = (1103515245 * s + 12345) % (2 ** 31)
    row = t["row"] * TILE + s % TILE
    s = (1103515245 * s + 12345) % (2 ** 31)
    col = t["col"] * TILE + s % TILE
    lon = -180 + (col + 0.5) / 120.0
    lat = 90 - (row + 0.5) / 120.0
    state, value = py_query(lon, lat)
    if state != "known":
        continue  # a sentinel/ocean cell — the suite's outside-extent sweep covered those
    hits += 1
    # the TS sampler answers the same value (run through the exported module)
    out = subprocess.run(
        ["node", "--input-type=module", "-e", f"""
import {{ readFileSync }} from 'node:fs';
import {{ createRasterSampling }} from '{REPO}/packages/sim-data/geo/src/sample.ts';
const lcMan = JSON.parse(readFileSync('{REPO}/data/geo/landcover/manifest.json', 'utf8'));
const terrMan = JSON.parse(readFileSync('{REPO}/data/geo/terrain/manifest.json', 'utf8'));
const s = createRasterSampling({{
  readTile: (product, tileFile) => {{
    try {{ return new Uint8Array(readFileSync('{REPO}/data/geo/' + product + '/' + tileFile)); }} catch {{ return null; }}
  }},
  terrainTiles: terrMan.tiles,
  landcoverTiles: lcMan.tiles,
}});
if (!('samplePoint' in s)) throw new Error('build refused: ' + JSON.stringify(s.error));
const r = s.samplePoint({lon!r}, {lat!r});
if (!r.ok) throw new Error('refused: ' + JSON.stringify(r.error));
const lc = r.result.landCover;
if (lc.status !== 'sampled') throw new Error('unknown: ' + JSON.stringify(lc));
console.log(lc.classId);
"""],
        capture_output=True, text=True, cwd=REPO)
    if out.returncode != 0:
        fail("R1", f"coordinate {i} ({lon:.4f},{lat:.4f}): sampler refused — {out.stderr.strip()[:120]}")
    if int(out.stdout.strip()) != value:
        fail("R1", f"coordinate {i} ({lon:.4f},{lat:.4f}): sampler {out.stdout.strip()} != independent {value}")
if hits < 15:
    fail("R1", f"only {hits} known cells among the 30 fresh coordinates — seed the walk differently")
ok("R1", f"({hits}/30 fresh coordinates match the independent reader)")

# ---- R2: 5 province aggregates with hand-rolled even-odd + direct reads ------
print("R2 — province aggregates (5 provinces, even-odd reference)")
prov = json.load(open(os.path.join(GEO, "provinces.geojson")))
by_name = {}
for f in prov["features"]:
    if f["geometry"] is None:
        continue
    by_name[(f["properties"]["name"], f["properties"]["admin"])] = f
PICKS = [("Madrid", "Spain"), ("Istanbul", "Turkey"), ("Tokyo", "Japan"), ("Luxembourg", "Luxembourg"), ("Amman", "Jordan")]
stride = 1
agg_checked = 0
for pick in PICKS:
    name, admin = pick
    f = by_name.get((name, admin))
    if f is None:
        continue  # some picks may not exist; require >= 3 found
    rings = []
    if f["geometry"]["type"] == "Polygon":
        polys = [f["geometry"]["coordinates"]]
    else:
        polys = f["geometry"]["coordinates"]
    xs, ys = [], []

    def walk(c):
        if isinstance(c[0], (int, float)):
            xs.append(c[0]); ys.append(c[1])
        else:
            for x in c:
                walk(x)

    for poly in polys:
        for ring in poly:
            rings.append(ring)
            walk(ring)
    west, south, east, north = min(xs), min(ys), max(xs), max(ys)

    def contains(lon, lat):
        inside = False
        for ring in rings:
            n = len(ring)
            j = n - 1
            for i in range(n):
                xi, yi = ring[i][0], ring[i][1]
                xj, yj = ring[j][0], ring[j][1]
                if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
                    inside = not inside
                j = i
        return inside

    ref_hist = {}
    r0 = max(0, math.floor((90 - north) * 120))
    r1 = min(21600 - 1, math.ceil((90 - south) * 120))
    c0 = max(0, math.floor((west + 180) * 120))
    c1 = min(43200 - 1, math.ceil((east + 180) * 120))
    for row in range(r0, r1 + 1, stride):
        for col in range(c0, c1 + 1, stride):
            lon = -180 + (col + 0.5) / 120.0
            lat = 90 - (row + 0.5) / 120.0
            if not contains(lon, lat):
                continue
            tid = f"r{row // TILE:02d}c{col // TILE:02d}"
            t = ledger.get(tid)
            if t is None:
                continue
            v = read_cell(t, os.path.join(GEO, "landcover", t["file"]), row, col)
            if v != 0:
                ref_hist[int(v)] = ref_hist.get(int(v), 0) + 1
    if not ref_hist:
        continue
    # the TS aggregate over the same full lattice (the module runs its own
    # even-odd scanline over the committed geometry — no injected PIP)
    geom_js = json.dumps(f["geometry"], separators=(",", ":"))
    js_src = f"""
import {{ readFileSync }} from 'node:fs';
import {{ createRasterSampling }} from '{REPO}/packages/sim-data/geo/src/sample.ts';
const lcMan = JSON.parse(readFileSync('{REPO}/data/geo/landcover/manifest.json', 'utf8'));
const terrMan = JSON.parse(readFileSync('{REPO}/data/geo/terrain/manifest.json', 'utf8'));
const s = createRasterSampling({{
  readTile: (product, tileFile) => {{
    try {{ return new Uint8Array(readFileSync('{REPO}/data/geo/' + product + '/' + tileFile)); }} catch {{ return null; }}
  }},
  terrainTiles: terrMan.tiles,
  landcoverTiles: lcMan.tiles,
}});
if (!('aggregateProvince' in s)) throw new Error('build refused: ' + JSON.stringify(s.error));
const GEOM = {geom_js};
const agg = s.aggregateProvince({{ provinceId: {f["properties"]["neId"]}, name: {name!r}, geometry: GEOM }});
if (!agg.ok) throw new Error('refused: ' + JSON.stringify(agg.error));
const out = {{}};
for (const sh of agg.aggregate.landCoverShares) out[String(sh.classId)] = sh.share;
console.log(JSON.stringify(out));
"""
    out = subprocess.run(["node", "--input-type=module", "-e", js_src],
                         capture_output=True, text=True, cwd=REPO)
    if out.returncode != 0:
        fail("R2", f"{name}/{admin}: aggregate refused — {out.stderr.strip()[:120]}")
    got = json.loads(out.stdout.strip())
    total_ref = sum(ref_hist.values())
    for k, ref_n in ref_hist.items():
        ref_share = ref_n / total_ref
        got_share = got.get(str(k), 0.0)
        if abs(got_share - ref_share) > 0.01:
            fail("R2", f"{name}/{admin}: class {k} share {got_share:.4f} vs reference {ref_share:.4f} (>1%)")
    agg_checked += 1
if agg_checked < 3:
    fail("R2", f"only {agg_checked} provinces aggregated — pick different provinces")
ok("R2", f"({agg_checked} provinces within 1% per class)")

# ---- R3: candidate grid spacing with pure-python haversine -------------------
print("R3 — candidate grid spacing (40 fresh pairs, haversine)")
out = subprocess.run(
    ["node", "--input-type=module", "-e", f"""
import {{ readFileSync }} from 'node:fs';
import {{ buildCandidateGrid }} from '{REPO}/packages/sim-data/geo/src/candidate-grid.ts';
const prov = JSON.parse(readFileSync('{REPO}/data/geo/provinces.geojson', 'utf8'));
const byName = new Map();
for (const f of prov.features) if (f.geometry) byName.set(f.properties.name + '|' + f.properties.admin, f);
const PICKS = [['Friesland', 'Netherlands'], ['Kent', 'United Kingdom'], ['Busan', 'South Korea']];
const pairs = [];
for (const [name, admin] of PICKS) {{
  const f = byName.get(name + '|' + admin);
  if (!f) continue;
  const g = buildCandidateGrid();
  const r = g.cellsOfProvince({{ provinceId: f.properties.neId, geometry: f.geometry }});
  if (!r.ok) continue;
  for (let i = 1; i < r.cells.length && pairs.length < 40; i++) {{
    const a = r.cells[i - 1], b = r.cells[i];
    if (a.row === b.row && b.col === a.col + 1) pairs.push([a.lon, a.lat, b.lon, b.lat]);
    else if (a.col === b.col && b.row === a.row + 1) pairs.push([a.lon, a.lat, b.lon, b.lat]);
  }}
}}
console.log(JSON.stringify(pairs));
"""],
    capture_output=True, text=True, cwd=REPO)
if out.returncode != 0:
    fail("R3", f"grid probe failed — {out.stderr.strip()[:150]}")
pairs = json.loads(out.stdout.strip())
if len(pairs) < 20:
    fail("R3", f"only {len(pairs)} fresh pairs collected")


def haversine_km(lon1, lat1, lon2, lat2):
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


worst = 0.0
for a_lon, a_lat, b_lon, b_lat in pairs:
    d = haversine_km(a_lon, a_lat, b_lon, b_lat)
    dev = abs(d - 5.0) / 5.0
    worst = max(worst, dev)
    if dev > 0.05:
        fail("R3", f"pair ({a_lon:.3f},{a_lat:.3f})-({b_lon:.3f},{b_lat:.3f}): {d:.3f} km deviates {dev * 100:.1f}%")
ok("R3", f"({len(pairs)} pairs within 5%; worst deviation {worst * 100:.2f}%)")

# ---- R4: lazy-cache identity + typed refusals --------------------------------
print("R4 — lazy-cache identity (500 repeats) + typed refusals")
out = subprocess.run(
    ["node", "--input-type=module", "-e", f"""
import {{ readFileSync }} from 'node:fs';
import {{ buildCandidateGrid }} from '{REPO}/packages/sim-data/geo/src/candidate-grid.ts';
const prov = JSON.parse(readFileSync('{REPO}/data/geo/provinces.geojson', 'utf8'));
const byName = new Map();
for (const f of prov.features) if (f.geometry) byName.set(f.properties.name + '|' + f.properties.admin, f);
const f = byName.get('Qom|Iran');
const g = buildCandidateGrid();
const first = g.cellsOfProvince({{ provinceId: f.properties.neId, geometry: f.geometry }});
let identical = true;
for (let i = 0; i < 500; i++) {{
  const r = g.cellsOfProvince({{ provinceId: f.properties.neId, geometry: f.geometry }});
  if (r.cells !== first.cells || r.generatedNow) identical = false;
}}
const noGeom = g.cellsOfProvince({{ provinceId: 999999, geometry: null }});
const degenerate = g.cellsOfProvince({{ provinceId: 999998, geometry: {{ type: 'Polygon', coordinates: [[[5,5],[5,5],[5,5],[5,5]]] }} }});
console.log(JSON.stringify({{ identical, firstCount: first.cells.length, noGeomCode: noGeom.ok ? null : noGeom.error.code, degenerateCode: degenerate.ok ? null : degenerate.error.code }}));
"""],
    capture_output=True, text=True, cwd=REPO)
if out.returncode != 0:
    fail("R4", f"cache probe failed — {out.stderr.strip()[:150]}")
res = json.loads(out.stdout.strip())
if not res["identical"]:
    fail("R4", "repeated queries did not return the identical list")
if res["noGeomCode"] != "GEO-GRID-NO-GEOMETRY" or res["degenerateCode"] != "GEO-GRID-EMPTY-BBOX":
    fail("R4", f"typed refusal codes wrong: {res}")
ok("R4", f"(500/500 identical; refusals {res['noGeomCode']} + {res['degenerateCode']})")

# ---- R5: districts decision independent walk ---------------------------------
print("R5 — districts decision (independent json walk)")
doc = json.load(open(os.path.join(GEO, "districts-source-decision.json")))
if doc.get("type") != "farmandeh/geo-districts-source-decision@1":
    fail("R5", "type mismatch")
cands = doc.get("candidates", [])
if len(cands) < 4:
    fail("R5", f"{len(cands)} candidates")
ext_classes = {c["sourceClass"] for c in cands if c["sourceClass"] in ("districts", "land-use", "districts+land-use")}
if len(ext_classes) < 2:
    fail("R5", f"only {len(ext_classes)} external source classes")
for c in cands:
    if not str(c.get("licenceStatus", "")).strip():
        fail("R5", f"candidate {c.get('id')} without licence status")
fallbacks = [c for c in cands if c.get("verdict") == "chosen-fallback"]
if len(fallbacks) != 1:
    fail("R5", f"{len(fallbacks)} chosen fallbacks")
b = doc.get("baseline", {})
if b.get("mode") != "procedural" or b.get("owner") != "URB" or not b.get("reasons"):
    fail("R5", "baseline not procedural (URB) with a reason")
ok("R5", f"({len(cands)} candidates, licence status on every row, 1 fallback, procedural URB baseline)")

# ---- R6: the committed JSON byte-equals the TS constant export ---------------
print("R6 — committed JSON vs the TS constant export")
out = subprocess.run(
    ["node", "--input-type=module", "-e", f"""
import {{ writeFileSync }} from 'node:fs';
import {{ DISTRICTS_SOURCE_DECISION }} from '{REPO}/packages/sim-data/geo/src/districts-decision.ts';
writeFileSync('/tmp/districts-ts-export.json', JSON.stringify(DISTRICTS_SOURCE_DECISION, null, 1) + '\\n');
"""],
    capture_output=True, text=True, cwd=REPO)
if out.returncode != 0:
    fail("R6", f"TS export failed — {out.stderr.strip()[:150]}")
a = open(os.path.join(GEO, "districts-source-decision.json"), "rb").read()
b2 = open("/tmp/districts-ts-export.json", "rb").read()
if a != b2:
    fail("R6", "the committed JSON differs from the TS constant export")
ok("R6", "(byte-equal)")

print(f"\nP05-RV-9: PASS — {len(passed)} independent numeric cross-checks (R1..R6)")
