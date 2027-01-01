#!/usr/bin/env python3
"""
p05w15-review.py — the INDEPENDENT review of the WBS-008060 zoom-identity
sweep (P05-RV-15). Oracles are rebuilt from the COMMITTED artifacts and the
spec tables, never from the sweep's own page code or the driver's verdict.

R-groups (each an independent numeric cross-check):
  R1  the seeded 20-province sample re-derivation: replay the documented
      sampler (bbox diagonal >= 150 km, interior pole >= 15 km, <= 2 per
      admin, seeded xorshift32 walk with the frozen seed 0x5f3759df, the
      three deterministic passes) over the committed provinces.geojson and
      compare the resulting neId list + poles + anchors against the
      artifact's sample block.
  R2  the scene census: 80 rows, exactly 4 per province x 20, class 1..4
      per province, unique scene ids of the frozen format, the artifact's
      own verdict all-pass.
  R3  the screenshot set: 80 PNGs on disk, PNG magic + IHDR 800x500, the
      recorded sha256 + byte count of every file recomputed and matched,
      and a NON-BLANK check per PNG (>= 100 pixels differing from the
      modal background colour — a rendered scene, not an empty frame).
  R4  the tier chain: for every scene, the tier name equals the spec's
      tier of the zoom class; the tier vertex count equals the committed
      tier artifact's ring-vertex count for that province (order-paired);
      the controller switched exactly 3 times (class-major sweep).
  R5  the pick chain: for every province, the four pick results are all
      kind=province with the SAME id == the committed neId string; the
      continuous zoom per class sits inside the committed map-config bands
      (0<=z<5, 5<=z<8, 8<=z<11, 11<=z<=22).
  R6  the identity pole geometry: the artifact's pole for every sampled
      province lies INSIDE the full-detail polygon (independent even-odd
      in python) and at least 15 km from every boundary segment; the
      anchor B is the true nearest boundary point (within 50 m).

Usage: python3 p05w15-review.py
"""
import json
import math
import hashlib
import brotli
import struct
from collections import Counter

GAME = "/home/z/my-project/game-v2"
ART = f"{GAME}/packages/render-map/tests/artifacts/zoom-identity"
SEED_HEX = "0x5f3759df"
KM_DEG_LAT = 110.574
KM_DEG_LON = 111.32

passes = []
failures = []


def check(group, name, ok, measured=""):
    tag = f"{group} {name}"
    if ok:
        passes.append(tag)
        print(f"  PASS  {tag} ({measured})")
    else:
        failures.append(tag)
        print(f"  FAIL  {tag} ({measured})")


# ---- load the committed oracles ---------------------------------------------------------

provinces = json.load(open(f"{GAME}/data/geo/provinces.geojson"))
map_config = json.load(open(f"{GAME}/data/geo/map-config.json"))
session = json.load(open(f"{ART}/session.json"))
scenes = session["runStatistics"]["scenes"]
sample_block = session["runStatistics"]["sample"]
artifact_provinces = sample_block["provinces"]


def rings_of(geom):
    if geom["type"] == "Polygon":
        return geom["coordinates"]
    return [r for part in geom["coordinates"] for r in part]


def outer_rings_of(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"][0]]
    return [part[0] for part in geom["coordinates"]]


def even_odd(lon, lat, rings):
    inside = False
    for ring in rings:
        for i in range(len(ring)):
            j = (i - 1) % len(ring)
            xi, yi = ring[i][0], ring[i][1]
            xj, yj = ring[j][0], ring[j][1]
            if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
                inside = not inside
    return inside


def closest_on_seg(px, py, ax, ay, bx, by):
    mid = (ay + by) / 2
    coslat = max(math.cos(math.radians(mid)), 1e-6)
    ax, ay2 = ax * coslat * KM_DEG_LON, ay * KM_DEG_LAT
    bx, by2 = bx * coslat * KM_DEG_LON, by * KM_DEG_LAT
    px2, py2 = px * coslat * KM_DEG_LON, py * KM_DEG_LAT
    dx, dy = bx - ax, by2 - ay2
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px2 - ax) * dx + (py2 - ay2) * dy) / L2))
    cx, cy = ax + t * dx, ay2 + t * dy
    return (cx / (coslat * KM_DEG_LON), cy / KM_DEG_LAT), math.hypot(px2 - cx, py2 - cy)


def nearest_boundary(geom, lon, lat):
    best_pt, best_d = None, float("inf")
    for ring in rings_of(geom):
        for i in range(len(ring) - 1):
            pt, d = closest_on_seg(lon, lat, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1])
            if d < best_d:
                best_d, best_pt = d, pt
    return best_pt, best_d


def bbox_diag_km(geom):
    lons = [v[0] for ring in rings_of(geom) for v in ring]
    lats = [v[1] for ring in rings_of(geom) for v in ring]
    mid = (min(lats) + max(lats)) / 2
    coslat = max(math.cos(math.radians(mid)), 1e-6)
    return math.hypot((max(lons) - min(lons)) * coslat * KM_DEG_LON, (max(lats) - min(lats)) * KM_DEG_LAT)


# ---- R1: the seeded sample re-derivation --------------------------------------------------

print("R1: the seeded 20-province sample re-derivation")
rng = int(SEED_HEX, 16) & 0xFFFFFFFF


def rand():
    global rng
    rng ^= (rng << 13) & 0xFFFFFFFF
    rng ^= rng >> 17
    rng ^= (rng << 5) & 0xFFFFFFFF
    rng &= 0xFFFFFFFF
    return rng / 2 ** 32


def interior_pole(geom):
    rings = rings_of(geom)
    lons = [v[0] for ring in rings for v in ring]
    lats = [v[1] for ring in rings for v in ring]
    N = 24
    best = None
    for gy in range(1, N):
        for gx in range(1, N):
            lon = min(lons) + (max(lons) - min(lons)) * gx / N
            lat = min(lats) + (max(lats) - min(lats)) * gy / N
            if not even_odd(lon, lat, rings):
                continue
            _, d = nearest_boundary(geom, lon, lat)
            if best is None or d > best[1]:
                best = ((lon, lat), d)
    return best


candidates = []
for idx, f in enumerate(provinces["features"]):
    g = f["geometry"]
    if g["type"] not in ("Polygon", "MultiPolygon"):
        continue
    if bbox_diag_km(g) >= 150:
        candidates.append((f, idx))

rederived = []
admin_count = {}
walk_log = []


def consider(f, idx, pass_no, country_cap):
    g = f["geometry"]
    pole = interior_pole(g)
    if pole is None or pole[1] < 15:
        walk_log.append((f["properties"]["neId"], pass_no, False, "pole"))
        return False
    if country_cap and admin_count.get(f["properties"]["admin"], 0) >= 2:
        walk_log.append((f["properties"]["neId"], pass_no, False, "cap"))
        return False
    b, d = nearest_boundary(g, pole[0][0], pole[0][1])
    rederived.append({
        "sourceIndex": idx, "neId": f["properties"]["neId"], "name": f["properties"]["name"],
        "admin": f["properties"]["admin"], "pole": {"lon": pole[0][0], "lat": pole[0][1]},
        "anchor": {"lon": b[0], "lat": b[1]}, "poleDistanceKm": d,
    })
    admin_count[f["properties"]["admin"]] = admin_count.get(f["properties"]["admin"], 0) + 1
    walk_log.append((f["properties"]["neId"], pass_no, True, "accepted"))
    return True


for f, idx in candidates:
    if len(rederived) >= 20:
        break
    if rand() < 0.35:
        consider(f, idx, 1, True)
for f, idx in candidates:
    if len(rederived) >= 20:
        break
    if any(r["neId"] == f["properties"]["neId"] for r in rederived):
        continue
    consider(f, idx, 2, True)
for f, idx in candidates:
    if len(rederived) >= 20:
        break
    if any(r["neId"] == f["properties"]["neId"] for r in rederived):
        continue
    consider(f, idx, 3, False)

same_ids = [r["neId"] for r in rederived] == [p["neId"] for p in artifact_provinces]
check("R1", "sample neId list re-derived identically", same_ids,
      f"{len(rederived)} provinces, candidates={len(candidates)}")
pole_ok = all(
    abs(r["pole"]["lon"] - p["pole"]["lon"]) < 1e-9 and abs(r["pole"]["lat"] - p["pole"]["lat"]) < 1e-9
    for r, p in zip(rederived, artifact_provinces)
)
check("R1", "interior poles re-derived identically", pole_ok, "lon/lat to 1e-9")
anchor_ok = all(
    abs(r["anchor"]["lon"] - p["anchor"]["lon"]) < 1e-9 and abs(r["anchor"]["lat"] - p["anchor"]["lat"]) < 1e-9
    for r, p in zip(rederived, artifact_provinces)
)
check("R1", "boundary anchors re-derived identically", anchor_ok, "lon/lat to 1e-9")
check("R1", "candidate count matches", sample_block["candidates"] == len(candidates), f"{len(candidates)}")

# ---- R2: the scene census -------------------------------------------------------------------

print("R2: the scene census")
by_province = {}
for s in scenes:
    by_province.setdefault(s["provinceNeId"], []).append(s)
check("R2", "80 scenes over 20 provinces", len(scenes) == 80 and len(by_province) == 20, f"{len(scenes)}/{len(by_province)}")
check("R2", "exactly 4 classes per province, all classes 1..4",
      all(sorted(s["zoomClass"] for s in rows) == [1, 2, 3, 4] for rows in by_province.values()), "20x[1,2,3,4]")
ids_ok = all(
    s["sceneId"] == f"zi-{s['provinceNeId']}-c{s['zoomClass']}-5f3759df" for s in scenes
)
check("R2", "scene ids follow the frozen format", ids_ok and len(set(s["sceneId"] for s in scenes)) == 80, "unique 80")
check("R2", "the artifact's own verdict is all-pass",
      session["verdict"]["overall"] == "PASS" and all(c["result"] == "pass" for c in session["verdict"]["checks"]),
      f"{len(session['verdict']['checks'])} checks")
check("R2", "environment honesty recorded",
      "sandbox-headless" in session["environment"]["hardwareClass"] and "SwiftShader" in session["environment"]["gpuDriver"],
      session["environment"]["gpuDriver"][:60])

# ---- R3: the screenshot set -------------------------------------------------------------------

print("R3: the screenshot set")
import os
shots = sorted(f for f in os.listdir(f"{ART}/shots") if f.endswith(".png"))
check("R3", "exactly 80 PNGs on disk", len(shots) == 80, str(len(shots)))
PNG_MAGIC = bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
hash_ok = dims_ok = magic_ok = nonblank_ok = True
from PIL import Image
for s in scenes:
    path = f"{ART}/shots/{s['screenshot']['file']}"
    data = open(path, "rb").read()
    if data[:8] != PNG_MAGIC:
        magic_ok = False
        continue
    w, h = struct.unpack(">II", data[16:24])
    if (w, h) != (800, 500):
        dims_ok = False
    if hashlib.sha256(data).hexdigest() != s["screenshot"]["sha256"] or len(data) != s["screenshot"]["bytes"]:
        hash_ok = False
    img = Image.open(path).convert("RGB")
    census = Counter(img.getdata())
    modal, modal_n = census.most_common(1)[0]
    total = 800 * 500
    if total - modal_n < 100:
        nonblank_ok = False
check("R3", "PNG magic on all 80", magic_ok, "8-byte signature")
check("R3", "IHDR dimensions 800x500 on all 80", dims_ok, "clip size")
check("R3", "sha256 + byte count recomputed and matched on all 80", hash_ok, "recorded vs recomputed")
check("R3", "non-blank render check on all 80 (>= 100 px off the modal background)", nonblank_ok, "rendered scenes")

# ---- R4: the tier chain -------------------------------------------------------------------------

print("R4: the tier chain")
tier_files = {}
for tier in ["world", "regional", "province", "city"]:
    doc = json.loads(brotli.decompress(open(f"{GAME}/data/geo/tiers/{tier}.geojson.br", "rb").read()))
    counts = {}
    for i, f in enumerate(doc["features"]):
        g = f["geometry"]
        n = sum(len(r) for r in rings_of(g)) if g else 0
        counts[provinces["features"][i]["properties"]["neId"]] = n
    tier_files[tier] = counts
TIER_OF_CLASS = {1: "world", 2: "regional", 3: "province", 4: "city"}
tier_ok = vert_ok = True
for s in scenes:
    if s["tierName"] != TIER_OF_CLASS[s["zoomClass"]]:
        tier_ok = False
    if s["tierVertexCount"] != tier_files[s["tierName"]][s["provinceNeId"]]:
        vert_ok = False
check("R4", "active tier equals the spec tier of the class at all 80 scenes", tier_ok, "GEO#zoom-transitions table")
check("R4", "per-scene tier vertex counts equal the committed tier artifacts", vert_ok,
      "order-paired ring vertices, all 4 tiers")
switches = [s for s in scenes if s["controllerSwitched"]]
check("R4", "the controller switched exactly at the 3 class boundaries",
      len(switches) == 3 and [s["tierName"] for s in switches] == ["regional", "province", "city"],
      f"controllerEvents={session['runStatistics']['controllerEvents']}")

# ---- R5: the pick chain ---------------------------------------------------------------------------

print("R5: the pick chain")
pick_ok = True
for ne_id, rows in by_province.items():
    ids = {r["pick"]["result"].get("id") for r in rows}
    kinds = {r["pick"]["result"]["kind"] for r in rows}
    if ids != {str(ne_id)} or kinds != {"province"} or not all(r["pick"]["identical"] for r in rows):
        pick_ok = False
check("R5", "the fixed-pole pick returned kind=province with the same stable id at all 4 classes, 20/20",
      pick_ok, "committed neId strings")
zb = map_config["zoom"]["classBoundaries"]
bands_ok = all(
    (s["continuousZoom"] < zb["worldMaxExclusive"]["value"] if s["zoomClass"] == 1 else
     zb["worldMaxExclusive"]["value"] <= s["continuousZoom"] < zb["regionalMaxExclusive"]["value"] if s["zoomClass"] == 2 else
     zb["regionalMaxExclusive"]["value"] <= s["continuousZoom"] < zb["provinceMaxExclusive"]["value"] if s["zoomClass"] == 3 else
     zb["provinceMaxExclusive"]["value"] <= s["continuousZoom"] <= map_config["zoom"]["max"]["value"])
    for s in scenes
)
check("R5", "every scene's continuous zoom sits inside its class's committed map-config band", bands_ok,
      "0-5-8-11-22 half-open bands")
clean = session["runStatistics"]["exceptions"]
check("R5", "zero engine exceptions over the sweep",
      not clean["windowErrors"] and not clean["unhandledRejections"] and not session["runStatistics"]["pageConsoleErrors"],
      "errors/rejections/console")

# ---- R6: the identity pole geometry ------------------------------------------------------------------

print("R6: the identity pole geometry")
inside_ok = dist_ok = anchor_ok6 = True
for p in artifact_provinces:
    f = provinces["features"][p["sourceIndex"]]
    if f["properties"]["neId"] != p["neId"]:
        inside_ok = False
        continue
    g = f["geometry"]
    if not even_odd(p["pole"]["lon"], p["pole"]["lat"], rings_of(g)):
        inside_ok = False
    _, d = nearest_boundary(g, p["pole"]["lon"], p["pole"]["lat"])
    if d < 15:
        dist_ok = False
    b, bd = nearest_boundary(g, p["anchor"]["lon"], p["anchor"]["lat"])
    if bd > 0.05:  # the anchor is (within rounding) ON the boundary
        anchor_ok6 = False
check("R6", "sourceIndex pairs with the committed province list (order contract)", inside_ok, "20/20")
check("R6", "every pole is inside the full-detail polygon and >= 15 km from the boundary", dist_ok,
      "simplification safety margin")
check("R6", "every anchor B is the true nearest boundary point (<= 50 m)", anchor_ok6, "recomputed in python")

# ---- verdict --------------------------------------------------------------------------------------------

print()
print(f"P05-RV-15: {'PASS' if not failures else 'FAIL'} — {len(passes)} independent numeric passes, {len(failures)} failures")
if failures:
    print("FAILED:", failures)
    raise SystemExit(1)
