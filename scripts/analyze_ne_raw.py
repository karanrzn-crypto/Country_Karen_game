#!/usr/bin/env python3
"""Analyse the Natural Earth raw files for wave-1 build decisions."""
import json, os

RAW = "/home/z/my-project/game-v2/data/geo/raw"

def load(name):
    with open(os.path.join(RAW, name), encoding="utf-8") as f:
        return json.load(f)

# --- admin-1 provinces ---
admin = load("ne_50m_admin_1_states_provinces.geojson")
feats = admin["features"]
print(f"admin-1 50m: {len(feats)} features, type={admin.get('type')}")
f0 = feats[0]
props = f0["properties"]
keys = sorted(props.keys())
print(f"  first feature props ({len(keys)} keys): {keys[:40]}")
# count null/empty names and null geometries
no_name = [f for f in feats if not (f.get("properties", {}).get("name") or "").strip()]
null_geom = [f for f in feats if f.get("geometry") is None]
no_srcid = [f for f in feats if not (f.get("properties", {}).get("ne_id"))]
print(f"  empty names: {len(no_name)}, null geometry: {len(null_geom)}, no ne_id: {len(no_srcid)}")
print(f"  name sample: {[f['properties'].get('name') for f in feats[:5]]}")
print(f"  ne_id sample: {[f['properties'].get('ne_id') for f in feats[:3]]}")
print(f"  admin sample: {[f['properties'].get('admin') for f in feats[:3]]}")
print(f"  feature_id sample: {[f.get('id') for f in feats[:3]]}")
# geometry types
from collections import Counter
gt = Counter(f["geometry"]["type"] if f.get("geometry") else "NULL" for f in feats)
print(f"  geometry types: {dict(gt)}")

# --- coastline ---
coast = load("ne_50m_coastline.geojson")
cf = coast["features"]
cgt = Counter(f["geometry"]["type"] if f.get("geometry") else "NULL" for f in cf)
closed = 0; open_ = 0
for f in cf:
    g = f.get("geometry")
    if g and g["type"] == "LineString":
        ring = g["coordinates"]
        if ring[0] == ring[-1]:
            closed += 1
        else:
            open_ += 1
print(f"\ncoastline 50m: {len(cf)} features, types={dict(cgt)}, closed rings={closed}, open={open_}")
print(f"  props sample: {sorted(cf[0]['properties'].keys())[:20]}")

# --- rivers ---
riv = load("ne_50m_rivers_lake_centerlines.geojson")
rf = riv["features"]
print(f"rivers 50m: {len(rf)} features, types={dict(Counter(f['geometry']['type'] if f.get('geometry') else 'NULL' for f in rf))}")
print(f"  props sample: {sorted(rf[0]['properties'].keys())[:20]}")

# --- lakes ---
lakes = load("ne_50m_lakes.geojson")
lf = lakes["features"]
print(f"lakes 50m: {len(lf)} features, types={dict(Counter(f['geometry']['type'] if f.get('geometry') else 'NULL' for f in lf))}")

# --- marine polys (chokepoints) ---
mar = load("ne_10m_geography_marine_polys.geojson")
mf = mar["features"]
names = [f["properties"].get("name") for f in mf]
strait_like = [n for n in names if n and any(w in n.lower() for w in ("strait", "channel", "passage", "canal", "sound", "belt"))]
print(f"\nmarine polys 10m: {len(mf)} features")
print(f"  strait-like names ({len(strait_like)}):")
for n in sorted(strait_like):
    print(f"    - {n}")
