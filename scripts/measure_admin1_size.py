#!/usr/bin/env python3
"""Measure the processed size of the 10m admin-1 dataset under different
normalisation strategies (property strip + coordinate precision)."""
import json, os

RAW = "/home/z/my-project/game-v2/data/geo/raw"
SRC = os.path.join(RAW, "ne_10m_admin_1_states_provinces.geojson")

with open(SRC, encoding="utf-8") as f:
    data = json.load(f)

feats = data["features"]
print(f"features: {len(feats)}")

# property vs geometry byte split (rough)
prop_bytes = sum(len(json.dumps(f.get("properties", {}))) for f in feats)
print(f"total property JSON bytes: {prop_bytes/1e6:.1f} MB")

# name/ne_id sanity
no_name = sum(1 for f in feats if not (f.get("properties", {}).get("name") or "").strip())
null_geom = sum(1 for f in feats if f.get("geometry") is None)
no_neid = sum(1 for f in feats if not f.get("properties", {}).get("ne_id"))
print(f"empty names: {no_name}, null geometry: {null_geom}, no ne_id: {no_neid}")

def round_coords(coords, nd):
    if isinstance(coords[0], (int, float)):
        return [round(coords[0], nd), round(coords[1], nd)]
    return [round_coords(c, nd) for c in coords]

def count_vertices(coords):
    if not coords:
        return 0
    if isinstance(coords[0], (int, float)):
        return 1
    return sum(count_vertices(c) for c in coords)

total_verts = sum(count_vertices(f["geometry"]["coordinates"]) for f in feats if f.get("geometry"))
print(f"total vertices: {total_verts:,}")

# processed size at different precisions
for nd in (7, 5, 4, 3):
    out = {"type": "FeatureCollection", "features": []}
    for f in feats[:200]:  # sample 200 features, extrapolate
        g = f.get("geometry")
        if g:
            g = {"type": g["type"], "coordinates": round_coords(g["coordinates"], nd)}
        p = f.get("properties", {})
        out["features"].append({
            "type": "Feature",
            "properties": {"neId": p.get("ne_id"), "name": p.get("name"), "admin": p.get("admin")},
            "geometry": g,
        })
    size = len(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print(f"precision {nd} decimals: 200-feature sample = {size/1e3:.0f} KB -> extrapolated {size/200*len(feats)/1e6:.1f} MB")
