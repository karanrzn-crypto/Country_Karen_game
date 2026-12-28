#!/usr/bin/env python3
"""Compute the geodesic reference table for the measure tests with pyproj
(GeographicLib/Karney — an implementation INDEPENDENT of the TS Vincenty
implementation under test). Values land in the committed fixture
measure-reference.json."""
import json
from pyproj import Geod

geod = Geod(ellps="WGS84")

# --- city pair coordinates (well-known values, documented in the fixture) ---
CITIES = {
    "tehran": (35.6892, 51.3890),
    "moscow": (55.7558, 37.6173),
    "cairo": (30.0444, 31.2357),
    "istanbul": (41.0082, 28.9784),
    "new-york": (40.7128, -74.0060),
    "los-angeles": (34.0522, -118.2437),
    "beijing": (39.9042, 116.4074),
    "london": (51.5074, -0.1278),
    "lagos": (6.5244, 3.3792),
    "sydney": (-33.8688, 151.2093),
    "wellington": (-41.2865, 174.7762),
    "sao-paulo": (-23.5505, -46.6333),
    "tokyo": (35.6762, 139.6503),
    "singapore": (1.3521, 103.8198),
    "delhi": (28.6139, 77.2090),
    "mumbai": (19.0760, 72.8777),
    "reykjavik": (64.1466, -21.9426),
    "cape-town": (-33.9249, 18.4241),
}

PAIRS = [
    ("tehran", "moscow", 2464.3, "spec GEO#coordinate-systems row 1"),
    ("cairo", "istanbul", 1234.1, "spec GEO#coordinate-systems row 2"),
    ("new-york", "los-angeles", 3943.9, "spec GEO#coordinate-systems row 3"),
    ("tehran", "beijing", None, "extended reference pair 4"),
    ("london", "lagos", None, "extended reference pair 5"),
    ("sydney", "wellington", None, "extended reference pair 6"),
    ("sao-paulo", "cairo", None, "extended reference pair 7"),
    ("tokyo", "singapore", None, "extended reference pair 8"),
    ("delhi", "mumbai", None, "extended reference pair 9"),
    ("reykjavik", "cape-town", None, "extended reference pair 10"),
]

out_pairs = []
for a, b, spec_km, note in PAIRS:
    lata, lona = CITIES[a]; latb, lonb = CITIES[b]
    az12, az21, dist = geod.inv(lona, lata, lonb, latb)
    km = dist / 1000.0
    delta = None if spec_km is None else (km - spec_km) / spec_km * 100
    out_pairs.append({
        "from": {"name": a, "lat": lata, "lon": lona},
        "to": {"name": b, "lat": latb, "lon": lonb},
        "geodesicKm": round(km, 3),
        "specKm": spec_km,
        "deltaPercentVsSpec": None if delta is None else round(delta, 3),
        "note": note,
    })
    flag = "" if spec_km is None else (" OK" if abs(delta) <= 0.1 else " OUT OF 0.1%!")
    print(f"{a:12s} -> {b:12s}: {km:10.3f} km" + (f"  (spec {spec_km}, delta {delta:+.3f}%{flag})" if spec_km else ""))

# --- the spec 2x2 degree box at lat 35 (authalic area ~40,511 km2) ---
# box centred at lat 35, lon 0: lon -1..+1, lat 34..36
import math
pts = []
# bottom edge lon -1 -> 1 at lat 34
n = 50
for i in range(n + 1):
    lon = -1.0 + 2.0 * i / n
    pts.append((lon, 34.0))
# right edge lat 34 -> 36 at lon 1
for i in range(1, n + 1):
    lat = 34.0 + 2.0 * i / n
    pts.append((1.0, lat))
# top edge lon 1 -> -1 at lat 36
for i in range(1, n + 1):
    lon = 1.0 - 2.0 * i / n
    pts.append((lon, 36.0))
# left edge lat 36 -> 34 at lon -1
for i in range(1, n):
    lat = 36.0 - 2.0 * i / n
    pts.append((-1.0, lat))

ring_lons = [p[0] for p in pts]; ring_lats = [p[1] for p in pts]
area_m2, perimeter = geod.polygon_area_perimeter(ring_lons, ring_lats)
box_km2 = area_m2 / 1e6
print(f"\n2x2 box at lat 35: authalic area {box_km2:.1f} km2 (spec ~40,511; delta {(box_km2-40511)/40511*100:+.3f}%)")

# --- 10 sample provinces from the dataset: areas via pyproj (reference) ---
data = json.load(open("/home/z/my-project/game-v2/data/geo/raw/ne_10m_admin_1_states_provinces.geojson", encoding="utf-8"))
feats = [f for f in data["features"] if (f["properties"].get("name") or "").strip()]

def walk_rings(coords):
    """yield (lons, lats) per ring"""
    if isinstance(coords[0][0], (int, float)):  # a ring
        yield coords
    else:
        for c in coords:
            yield from walk_rings(c)

# deterministic sample: spread across the dataset + the 3 spec example provinces
TARGETS = ["Luxembourg", "Sakha (Yakutia)", "Mazandaran", "Western Australia", "Texas",
           "Ontario", "Amazonas", "Krasnoyarsk", "Groningen", "Hokkaidō"]
sample = []
for t in TARGETS:
    for f in feats:
        if f["properties"].get("name") == t:
            sample.append(f)
            break

def bbox_of(f):
    lons = []; lats = []
    for ring in walk_rings(f["geometry"]["coordinates"]):
        for lon, lat in ring:
            lons.append(lon); lats.append(lat)
    return min(lons), min(lats), max(lons), max(lats)

prov_refs = []
for f in sample:
    name = f["properties"]["name"]
    admin = f["properties"].get("admin")
    g = f["geometry"]
    total_m2 = 0.0
    parts = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    for part in parts:  # part = [outer, hole1, ...]
        outer_lons = [p[0] for p in part[0]]
        outer_lats = [p[1] for p in part[0]]
        a_out, _ = geod.polygon_area_perimeter(outer_lons, outer_lats)
        a_holes = 0.0
        for hole in part[1:]:
            hl = [p[0] for p in hole]; hb = [p[1] for p in hole]
            a_h, _ = geod.polygon_area_perimeter(hl, hb)
            a_holes += a_h
        total_m2 += abs(a_out) - abs(a_holes)
    prov_refs.append({
        "name": name,
        "admin": admin,
        "neId": f["properties"]["ne_id"],
        "authalicAreaKm2": round(total_m2 / 1e6, 3),
    })
    print(f"province {name:20s} ({admin}): {total_m2/1e6:14.3f} km2")

doc = {
    "_comment": "Geodesic reference table for packages/sim-data/geo measure tests. Independent implementation: pyproj 3.7.2 (Proj.4/GeographicLib Karney geodesics, WGS84). The spec pairs reproduce docs/spec/GEO.md#coordinate-systems within 0.1 percent.",
    "independentImplementation": "pyproj-3.7.2-Geod-WGS84",
    "cityPairs": out_pairs,
    "boxArea": {
        "description": "2x2 degree box centred at lat 35 lon 0 (spec GEO#coordinate-systems authalic-area rejection test)",
        "latMin": 34.0, "latMax": 36.0, "lonMin": -1.0, "lonMax": 1.0,
        "authalicKm2": round(box_km2, 3),
        "specKm2": 40511,
    },
    "provinceAreas": prov_refs,
}
with open("/home/z/my-project/scripts/measure-reference.json", "w", encoding="utf-8") as fh:
    json.dump(doc, fh, ensure_ascii=False, indent=1)
print("\nreference table written to scripts/measure-reference.json")
