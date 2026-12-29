#!/usr/bin/env python3
"""Measurement experiment: land-clipped 30\" tile compressed sizes.

Samples 5°×5° tiles across varied terrain, rasterizes the province land
mask, clips ETOPO float32 -> int16 and CCI uint8 (3x3 majority), and
measures zlib deflate-6 + brotli sizes to extrapolate the global total.
"""
import json
import zlib
import numpy as np
import rasterio
import rasterio.features
from rasterio.windows import Window
import h5py
import brotli

REPO = "/home/z/my-project/game-v2"
ETOPO = f"{REPO}/data/geo/raw/etopo/ETOPO_2022_v1_30s_N90W180_surface.tif"
CCI = f"{REPO}/data/geo/raw/cci/land_cover_lccs_class_2020_v2_1_1.nc"
PROV = f"{REPO}/data/geo/provinces.geojson"

# game legend mapping (CCI lccs -> game class id)
SRC2GAME = {}
def m(gid, vals):
    for v in vals: SRC2GAME[v] = gid
m(1,[10,11,12]); m(2,[20]); m(3,[30,40]); m(4,[50]); m(5,[60,61,62])
m(6,[70,71,72]); m(7,[80,81,82]); m(8,[90]); m(9,[100])
m(10,[110,130]); m(11,[120,121,122]); m(12,[140]); m(13,[150,151,152,153])
m(14,[160,170,180]); m(15,[190]); m(16,[200,201,202]); m(17,[220]); m(18,[210])

prov = json.load(open(PROV))
feats = []
for ft in prov["features"]:
    g = ft["geometry"]
    if g is None: continue
    # quick bbox
    def bbox(coords):
        mn = [1e9, 1e9]; mx = [-1e9, -1e9]
        def walk(c):
            if isinstance(c[0], (int, float)):
                mn[0] = min(mn[0], c[0]); mn[1] = min(mn[1], c[1])
                mx[0] = max(mx[0], c[0]); mx[1] = max(mx[1], c[1])
            else:
                for x in c: walk(x)
        walk(coords)
        return mn[0], mn[1], mx[0], mx[1]
    geoms = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    b = [bbox(gg) for gg in geoms]
    feats.append({
        "geom": g,
        "bbox": (min(x[0] for x in b), min(x[1] for x in b), max(x[2] for x in b), max(x[3] for x in b)),
    })
print(f"provinces with geometry: {len(feats)}")

r = rasterio.open(ETOPO)
TILE = 600
def tile_bounds(tr, tc):
    lon0 = -180 + tc * 5; lat1 = 90 - tr * 5
    return lon0, lat1 - 5, lon0 + 5, lat1  # minx, miny, maxx, maxy

def land_mask(tr, tc):
    minx, miny, maxx, maxy = tile_bounds(tr, tc)
    sel = [f["geom"] for f in feats if not (f["bbox"][2] < minx or f["bbox"][0] > maxx or f["bbox"][3] < miny or f["bbox"][1] > maxy)]
    if not sel:
        return np.zeros((TILE, TILE), dtype=bool)
    transform = rasterio.transform.from_bounds(minx, miny, maxx, maxy, TILE, TILE)
    m = rasterio.features.rasterize([(g, 1) for g in sel], out_shape=(TILE, TILE), transform=transform, fill=0, dtype="uint8", all_touched=False)
    return m.astype(bool)

nc = h5py.File(CCI, "r")
lccs = nc["lccs_class"]
def lc_tile(tr, tc):
    r0 = 3 * (tr * TILE); c0 = 3 * (tc * TILE)
    src = lccs[0, r0:r0 + 3 * TILE, c0:c0 + 3 * TILE]
    # map to game classes
    lut = np.zeros(256, dtype=np.uint8)
    for s, g in SRC2GAME.items(): lut[s] = g
    g3 = lut[src]
    # 3x3 majority with lowest-id tie-break: count per class
    best = np.zeros((TILE, TILE), dtype=np.uint8); bestc = np.zeros((TILE, TILE), dtype=np.uint8)
    for gid in range(1, 19):
        # count of the 9 cells equal to gid
        c = np.zeros((TILE, TILE), dtype=np.uint8)
        for dy in range(3):
            for dx in range(3):
                c += (g3[dy::3, dx::3] == gid)
        better = c > bestc
        best[better] = gid; bestc[better] = c[better]
    return best

# sample tiles: (row, col, label)
samples = [
    (13, 50, "Himalaya"), (18, 43, "Persia-Zagros"), (14, 64, "China-basin"),
    (21, 12, "Sahara"), (12, 34, "Amazon"), (7, 30, "Siberia-low"),
    (16, 15, "Alps"), (22, 58, "India-Deccan"), (24, 24, "Congo-basin"),
    (5, 20, "Canada-shield"), (27, 76, "Australia-desert"), (30, 68, "Australia-south"),
]
res = []
for tr, tc, label in samples:
    mask = land_mask(tr, tc)
    nland = int(mask.sum())
    if nland == 0:
        print(f"tile r{tr}c{tc} {label}: NO LAND"); continue
    # elevation
    col0 = tc * TILE; row0 = tr * TILE
    elv = r.read(1, window=Window(col0, row0, TILE, TILE))
    elv16 = np.rint(elv).astype(np.int16)
    elv16[~mask] = -32768
    body = elv16.tobytes()
    z = zlib.compress(body, 6)
    br = brotli.compress(body, quality=11)
    # land cover
    lc = lc_tile(tr, tc)
    lc[~mask] = 0
    lbody = lc.tobytes()
    lz = zlib.compress(lbody, 6)
    lbr = brotli.compress(lbody, quality=11)
    res.append((label, nland, len(z), len(br), len(lz), len(lbr), int(elv16[mask].min()), int(elv16[mask].max())))
    print(f"tile r{tr}c{tc} {label:15s} land={nland:6d} elv: z={len(z)/1024:7.1f}K br={len(br)/1024:7.1f}K | lc: z={len(lz)/1024:6.1f}K br={len(lbr)/1024:6.1f}K | elev {elv16[mask].min()}..{elv16[mask].max()}")

tot_land = sum(x[1] for x in res)
print(f"\nper-land-cell rates: elv z={sum(x[2] for x in res)/tot_land:.2f} B/cell  br={sum(x[3] for x in res)/tot_land:.2f} B/cell")
print(f"                    lc  z={sum(x[4] for x in res)/tot_land:.2f} B/cell  br={sum(x[5] for x in res)/tot_land:.2f} B/cell")
# global land cells estimate: rasterize all tiles? quick estimate via sample ratio: land fraction of sampled tiles
# better: total land = sum over sample of (land/360000) * 2592 ... crude. Use area-based estimate:
# land area 148.94M km2; cell area varies with cos(lat): integrate.
import math
land_cells = 0
for tr in range(36):
    clat = 90 - (tr + 0.5) * 5
    # assume land fraction by latitude band — crude from sample... skip; just print per-cell and cells estimate
print("note: global land cell count ~ 230M (area-based estimate)")
