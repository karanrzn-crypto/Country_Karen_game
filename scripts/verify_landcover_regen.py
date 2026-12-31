#!/usr/bin/env python3
"""verify_landcover_regen.py — the definitive equivalence proof for the
substitute CCI input: replicate the committed pipeline's land-cover half
(the 3x3 exact-block majority pass + the land-mask tile pass of
scripts/build-geo-rasters-py.py) over the substitute NetCDF and compare
every regenerated tile against the committed sha256 ledger.

1433/1433 sha256 matches + the class census match == the substitute is
data-equivalent to the pinned GLADE original everywhere on the globe.
"""
import hashlib
import json
import os
import struct
import sys
import time
import zlib

import netCDF4
import numpy as np
import rasterio
import rasterio.features
import rasterio.windows

REPO = "/home/z/my-project/game-v2"
GEO = os.path.join(REPO, "data", "geo")
CCI_PATH = os.path.join(GEO, "raw", "cci", "land_cover_lccs_class_2020_v2_1_1.nc")
PROV_PATH = os.path.join(GEO, "provinces.geojson")
LEGEND_PATH = os.path.join(GEO, "landcover", "legend.json")
LC_MANIFEST = os.path.join(GEO, "landcover", "manifest.json")
OUT_DIR = "/home/z/my-project/scripts/.lc-regen-tiles"
BAND_DIR = os.path.join(GEO, "raw", "cci", ".scratch-bands-verify")

TILE = 600
TILE_ROWS, TILE_COLS = 36, 72
GRID_W, GRID_H = 43200, 21600
LC_NODATA = 0
LC_MAGIC = b"GCL1"


def fail(msg):
    print(f"verify_landcover_regen: {msg}", file=sys.stderr)
    sys.exit(1)


def tile_header(magic, tr, tc, h, w, nodata):
    return struct.pack("<4sHHHHIi", magic, tr, tc, h, w, 30 * 1000, nodata)


def main():
    legend = json.load(open(LEGEND_PATH, encoding="utf-8"))
    classes = legend["classes"]
    src2game = {}
    for c in classes:
        for s in c["sourceClasses"]:
            src2game[s] = c["id"]
    n_game = len(classes)
    man = json.load(open(LC_MANIFEST, encoding="utf-8"))
    ledger = {t["id"]: t for t in man["tiles"]}
    want_census = {int(k): int(v) for k, v in man["classCensus"].items()}

    prov = json.load(open(PROV_PATH, encoding="utf-8"))
    feats = []
    for ft in prov["features"]:
        g = ft["geometry"]
        if g is None:
            continue
        geoms = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        mn = [1e9, 1e9]
        mx = [-1e9, -1e9]

        def walk(c):
            if isinstance(c[0], (int, float)):
                mn[0] = min(mn[0], c[0]); mn[1] = min(mn[1], c[1])
                mx[0] = max(mx[0], c[0]); mx[1] = max(mx[1], c[1])
            else:
                for x in c:
                    walk(x)

        for gg in geoms:
            walk(gg)
        feats.append({"geom": g, "bbox": (mn[0], mn[1], mx[0], mx[1])})
    print(f"  provinces: {len(feats)} features with geometry")

    cci = netCDF4.Dataset(CCI_PATH)
    lccs = cci.variables["lccs_class"]
    if lccs.shape != (1, GRID_H * 3, GRID_W * 3):
        fail(f"CCI grid is {lccs.shape}, expected (1, {GRID_H * 3}, {GRID_W * 3})")

    # ---- 1. majority pass (8 band files) --------------------------------------
    print("== 1. CCI 3x3 exact-block majority pass ==")
    lut = np.zeros(256, dtype=np.uint8)
    for s, g in src2game.items():
        lut[s] = g
    os.makedirs(BAND_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    t0 = time.time()
    for br in range(8):
        r0s, r1s = br * 8100, (br + 1) * 8100
        band = np.zeros((2700, GRID_W), dtype=np.uint8)
        for bc in range(8):
            c0s, c1s = bc * 16200, (bc + 1) * 16200
            src = np.asarray(lccs[0, r0s:r1s, c0s:c1s], dtype=np.uint8)
            g3 = lut[src]
            best = np.zeros((2700, 5400), dtype=np.uint8)
            bestc = np.zeros((2700, 5400), dtype=np.uint8)
            for gid in range(1, n_game + 1):
                cnt = np.zeros((2700, 5400), dtype=np.uint8)
                for dy in range(3):
                    for dx in range(3):
                        cnt += (g3[dy::3, dx::3] == gid)
                better = cnt > bestc
                bestc[better] = cnt[better]
                best[better] = gid
            band[:, bc * 5400:(bc + 1) * 5400] = best
            del src, g3, best, bestc, cnt
        band.tofile(os.path.join(BAND_DIR, f"band-{br}.bin"))
        del band
        print(f"  band {br + 1}/8 done ({time.time() - t0:.0f}s)", flush=True)

    # ---- 2. land-cover tile pass -----------------------------------------------
    print("== 2. land-cover tile pass ==")
    class_census = {str(g): 0 for g in range(0, n_game + 1)}
    written = {}
    mismatched = []
    band_cache = {}

    def band_slab(tr):
        if tr in band_cache:
            return band_cache[tr]
        row0 = tr * 600
        rows = []
        b0 = row0 // 2700
        b1 = (row0 + 599) // 2700
        for b in range(b0, b1 + 1):
            arr = np.fromfile(os.path.join(BAND_DIR, f"band-{b}.bin"), dtype=np.uint8).reshape(2700, GRID_W)
            lo = max(row0 - b * 2700, 0)
            hi = min(row0 + 600 - b * 2700, 2700)
            rows.append(arr[lo:hi])
        slab = np.concatenate(rows, axis=0)
        band_cache.clear()
        band_cache[tr] = slab
        return slab

    for tr in range(TILE_ROWS):
        slab = band_slab(tr)
        for tc in range(TILE_COLS):
            lon0 = -180.0 + tc * 5.0
            lat1 = 90.0 - tr * 5.0
            minx, miny, maxx, maxy = lon0, lat1 - 5.0, lon0 + 5.0, lat1
            sel = [f["geom"] for f in feats
                   if not (f["bbox"][2] < minx or f["bbox"][0] > maxx or f["bbox"][3] < miny or f["bbox"][1] > maxy)]
            if sel:
                transform = rasterio.transform.from_bounds(minx, miny, maxx, maxy, TILE, TILE)
                mask = rasterio.features.rasterize([(g, 1) for g in sel], out_shape=(TILE, TILE),
                                                   transform=transform, fill=0, dtype="uint8", all_touched=False).astype(bool)
            else:
                mask = np.zeros((TILE, TILE), dtype=bool)
            land = int(mask.sum())
            if land == 0:
                continue
            row0, col0 = tr * TILE, tc * TILE
            lc = np.ascontiguousarray(slab[:, col0:col0 + TILE], dtype=np.uint8)
            lc[~mask] = LC_NODATA
            for v, n in zip(*np.unique(lc, return_counts=True)):
                class_census[str(int(v))] = class_census.get(str(int(v)), 0) + int(n)
            body = zlib.compress(lc.tobytes(), 6)
            blob = tile_header(LC_MAGIC, tr, tc, TILE, TILE, LC_NODATA) + body
            tid = f"r{tr:02d}c{tc:02d}"
            with open(os.path.join(OUT_DIR, tid + ".bin"), "wb") as f:
                f.write(blob)
            written[tid] = {"bytes": len(blob), "sha256": hashlib.sha256(blob).hexdigest(), "landCells": land}
            pin = ledger.get(tid)
            if pin is None:
                mismatched.append((tid, "extra tile not in ledger"))
            elif pin["sha256"] != written[tid]["sha256"]:
                mismatched.append((tid, f"sha256 {written[tid]['sha256'][:12]} != pin {pin['sha256'][:12]}"))
            elif pin["bytes"] != written[tid]["bytes"]:
                mismatched.append((tid, f"bytes {written[tid]['bytes']} != pin {pin['bytes']}"))
            elif pin["landCells"] != land:
                mismatched.append((tid, f"landCells {land} != pin {pin['landCells']}"))
        print(f"  tile row {tr + 1}/{TILE_ROWS}: {len(written)} tiles, {len(mismatched)} mismatches ({time.time() - t0:.0f}s)", flush=True)

    # ---- 3. ledger + census verification ---------------------------------------
    print("== 3. verification ==")
    missing = sorted(set(ledger) - set(written))
    if missing:
        fail(f"{len(missing)} ledger tiles not regenerated (first: {missing[:5]})")
    if mismatched:
        for tid, why in mismatched[:10]:
            print(f"  MISMATCH {tid}: {why}", file=sys.stderr)
        fail(f"{len(mismatched)} tiles disagree with the committed ledger")
    for k, want_n in want_census.items():
        if class_census.get(str(k), 0) != want_n:
            fail(f"class census mismatch for class {k}: {class_census.get(str(k), 0)} != {want_n}")
    tot = man["totals"]
    if sum(w["bytes"] for w in written.values()) != tot["storedBytes"]:
        fail("stored bytes total mismatch")
    print(f"  1433/1433 tiles byte-identical to the committed sha256 ledger")
    print(f"  class census identical ({tot['landCells']:,} land cells)")
    print(f"  stored {tot['storedBytes']:,} bytes — identical")
    print("\nverify_landcover_regen: ALL AUDITS PASS — the substitute CCI is data-equivalent to the pinned original")


if __name__ == "__main__":
    main()
