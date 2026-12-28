#!/usr/bin/env python3
"""Prototype the authalic-area + centroid formulas that will be ported to TS.
Candidate (a): Chamberlain-Duquette trapezoid formula on the authalic sphere
(latitudes mapped to authalic latitude, radius R2 = authalic radius)."""
import json, math
from pyproj import Geod

# WGS84
A = 6378137.0
F = 1 / 298.257223563
E2 = F * (2 - F)
E = math.sqrt(E2)
B = A * (1 - F)

def q_of_phi(phi):
    """authalic latitude integrand q(phi)."""
    s = math.sin(phi)
    return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * math.log((1 - E * s) / (1 + E * s)))

Q_PI_2 = q_of_phi(math.pi / 2)
R2 = A * math.sqrt(Q_PI_2 / 2)  # authalic radius
print(f"authalic radius R2 = {R2:.4f} m (expected ~6371007.181)")

def authalic_lat(phi):
    q = q_of_phi(phi)
    return math.asin(q / Q_PI_2)

def ring_area_cd(ring):
    """Chamberlain-Duquette signed area on the authalic sphere, m^2.
    ring = [(lon_deg, lat_deg), ...] closed or open."""
    if ring[0] != ring[-1]:
        ring = list(ring) + [ring[0]]
    s = 0.0
    n = len(ring)
    for i in range(n - 1):
        lon1, lat1 = ring[i]
        lon2, lat2 = ring[i + 1]
        l1 = math.radians(lon1); b1 = authalic_lat(math.radians(lat1))
        l2 = math.radians(lon2); b2 = authalic_lat(math.radians(lat2))
        s += (l2 - l1) * (2 + math.sin(b1) + math.sin(b2))
    return R2 * R2 * s / 2  # signed: CCW positive

def polygon_area(parts):
    """parts = [[outer, hole1, ...], ...] GeoJSON polygons."""
    total = 0.0
    for part in parts:
        total += abs(ring_area_cd(part[0]))
        for hole in part[1:]:
            total -= abs(ring_area_cd(hole))
    return total

# --- reference comparison ---
geod = Geod(ellps="WGS84")
data = json.load(open("/home/z/my-project/game-v2/data/geo/raw/ne_10m_admin_1_states_provinces.geojson", encoding="utf-8"))
# NOTE: province NAMES are not unique (Amazonas: PER/BRA/COL; Luxembourg:
# BEL country-province vs LUX country) — the reference table identifies
# provinces by their unique neId, never by name.
refdoc = json.load(open("/home/z/my-project/scripts/measure-reference.json", encoding="utf-8"))
by_neid = {f["properties"].get("ne_id"): f for f in data["features"] if f["properties"].get("name")}
TARGETS = [(p["neId"], p["name"], p["authalicAreaKm2"]) for p in refdoc["provinceAreas"]]

print(f"\n{'province':22s} {'pyproj km2':>14s} {'CD-authalic km2':>15s} {'delta %':>9s}")
worst = 0.0
for neid, name, ref_km2 in TARGETS:
    f = by_neid[neid]
    g = f["geometry"]
    parts = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    mine = polygon_area(parts)
    ref = ref_km2 * 1e6
    delta = (mine - ref) / ref * 100
    worst = max(worst, abs(delta))
    print(f"{name:22s} {ref/1e6:14.3f} {mine/1e6:15.3f} {delta:+9.4f}")

# --- the 2x2 box ---
box = [(-1, 34), (1, 34), (1, 36), (-1, 36)]
mine = abs(ring_area_cd(box))
print(f"\n2x2 box: CD-authalic {mine/1e6:.3f} km2 vs spec 40511 (delta {(mine/1e6-40511)/40511*100:+.4f}%)")
print(f"worst province delta: {worst:.4f}% (acceptance 0.1%)")
