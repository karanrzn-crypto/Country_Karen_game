#!/usr/bin/env python3
"""Inspect the 7 empty-name features and measure brotli sizes of processed data."""
import json, os, brotli  # python brotli if available, else fall back to gzip measurement

RAW = "/home/z/my-project/game-v2/data/geo/raw"
SRC = os.path.join(RAW, "ne_10m_admin_1_states_provinces.geojson")

with open(SRC, encoding="utf-8") as f:
    data = json.load(f)
feats = data["features"]

# --- the empty-name features ---
print("=== empty-name features ===")
for i, f in enumerate(feats):
    p = f.get("properties", {})
    if not (p.get("name") or "").strip():
        alt = {k: p.get(k) for k in ("name_en", "name_alt", "gn_name", "gns_name", "woe_name", "admin", "adm0_a3", "iso_3166_2", "type_en", "type") if p.get(k)}
        print(f"  idx {i}: ne_id={p.get('ne_id')} admin={p.get('admin')} alts={alt}")

# --- name-field availability overall ---
has_name_en = sum(1 for f in feats if (f["properties"].get("name_en") or "").strip())
print(f"\nfeatures with non-empty name_en: {has_name_en}/{len(feats)}")

# --- processed size + compression measurement (200-feature samples are exact enough) ---
def round_coords(coords, nd):
    if isinstance(coords[0], (int, float)):
        return [round(coords[0], nd), round(coords[1], nd)]
    return [round_coords(c, nd) for c in coords]

def process(feats, nd):
    out = []
    for f in feats:
        p = f.get("properties", {})
        g = f.get("geometry")
        if g and nd is not None:
            g = {"type": g["type"], "coordinates": round_coords(g["coordinates"], nd)}
        name = (p.get("name") or "").strip() or (p.get("name_en") or "").strip() or ""
        out.append({
            "type": "Feature",
            "properties": {"neId": p.get("ne_id"), "name": name, "admin": p.get("admin")},
            "geometry": g,
        })
    return {"type": "FeatureCollection", "features": out}

import gzip
try:
    import brotli as br
    HAVE_BROTLI = True
except ImportError:
    HAVE_BROTLI = False
    print("(python brotli not available — measuring gzip; node brotli will be smaller)")

for nd, label in ((None, "source precision"), (5, "5 decimals"), (4, "4 decimals")):
    # sample of 400 features spread across the file for representativeness
    sample = [feats[i] for i in range(0, len(feats), max(1, len(feats)//400))][:400]
    doc = process(sample, nd)
    raw = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    gz = len(gzip.compress(raw, 9))
    line = f"{label}: 400-feat raw={len(raw)/1e3:.0f}KB gzip={gz/1e3:.0f}KB"
    if HAVE_BROTLI:
        b = len(br.compress(raw, mode=br.MODE_TEXT, quality=11))
        line += f" brotli={b/1e3:.0f}KB"
    # extrapolate to full dataset
    factor = len(feats) / 400
    line += f"  -> full est: raw={len(raw)*factor/1e6:.0f}MB gzip={gz*factor/1e6:.1f}MB"
    if HAVE_BROTLI:
        line += f" brotli={b*factor/1e6:.1f}MB"
    print(line)

# --- hydrography processed estimate ---
total_hydro = 0
for fn, cls in (("ne_50m_coastline.geojson", "coastline"), ("ne_50m_rivers_lake_centerlines.geojson", "river"), ("ne_50m_lakes.geojson", "lake")):
    with open(os.path.join(RAW, fn), encoding="utf-8") as f:
        d = json.load(f)
    fs = d["features"]
    doc = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"class": cls, **({"name": p.get("name")} if p.get("name") else {})},
         "geometry": f.get("geometry")}
        for f in fs for p in [f.get("properties", {})]
    ]}
    raw = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
    gz = len(gzip.compress(raw, 9))
    line = f"{cls}: {len(fs)} features raw={len(raw)/1e6:.1f}MB gzip={gz/1e6:.1f}MB"
    if HAVE_BROTLI:
        line += f" brotli={len(br.compress(raw, mode=br.MODE_TEXT, quality=11))/1e6:.1f}MB"
    print(line)
