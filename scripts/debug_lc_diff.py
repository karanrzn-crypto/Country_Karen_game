#!/usr/bin/env python3
"""debug_lc_diff.py — per-cell diff: committed land-cover tiles vs the
3x3 majority recomputed from the substitute CCI, over the 10 fixture
provinces. Prints the differing cells with their source 3x3 blocks."""
import json
import math
import os
import struct
import zlib

import netCDF4
import numpy as np
import rasterio
import rasterio.windows
from rasterio.features import rasterize
from rasterio.transform import from_origin

REPO = "/home/z/my-project/game-v2"
GEO = os.path.join(REPO, "data", "geo")
PROV = os.path.join(GEO, "provinces.geojson")
LEGEND = os.path.join(GEO, "landcover", "legend.json")
LC_TILES = os.path.join(GEO, "landcover", "tiles")
CCI = os.path.join(GEO, "raw", "cci", "land_cover_lccs_class_2020_v2_1_1.nc")

PROVINCE_SELECTION = [
    ("Monaco", "Monaco"), ("Isle of Man", "Isle of Man"), ("Gibraltar", "Gibraltar"),
    ("Berlin", "Germany"), ("Hamburg", "Germany"), ("Bremen", "Germany"),
    ("Australian Capital Territory", "Australia"), ("District of Columbia", "United States of America"),
    ("Qom", "Iran"), ("Alborz", "Iran"),
]
CELLS_PER_DEG = 120
GLOBAL_ROWS, GLOBAL_COLS = 21600, 43200
TILE = 600
LC_NODATA = 0


def read_tile(tid):
    with open(os.path.join(LC_TILES, tid + ".bin"), "rb") as f:
        blob = f.read()
    magic, tr, tc, h, w, mas, nd = struct.unpack("<4sHHHHIi", blob[:20])
    body = zlib.decompress(blob[20:])
    return np.frombuffer(body, dtype=np.uint8).reshape(h, w)


def main():
    prov = json.load(open(PROV, encoding="utf-8"))
    legend = json.load(open(LEGEND, encoding="utf-8"))
    lut = np.full(256, 255, dtype=np.uint8)
    for c in legend["classes"]:
        for v in c["sourceClasses"]:
            lut[v] = c["id"]
    by_name = {}
    for f in prov["features"]:
        if f["geometry"] is None:
            continue
        by_name.setdefault((f["properties"]["name"], f["properties"]["admin"]), f)

    cci = netCDF4.Dataset(CCI)
    lccs = cci.variables["lccs_class"]

    for name, admin in PROVINCE_SELECTION:
        f = by_name[(name, admin)]
        geom = f["geometry"]
        xs, ys = [], []

        def walk(c):
            if isinstance(c[0], (int, float)):
                xs.append(c[0]); ys.append(c[1])
            else:
                for x in c:
                    walk(x)
        walk(geom["coordinates"])
        west, south, east, north = min(xs), min(ys), max(xs), max(ys)
        r0 = max(0, math.floor((90 - north) * CELLS_PER_DEG))
        r1 = min(GLOBAL_ROWS, math.ceil((90 - south) * CELLS_PER_DEG))
        c0 = max(0, math.floor((west + 180) * CELLS_PER_DEG))
        c1 = min(GLOBAL_COLS, math.ceil((east + 180) * CELLS_PER_DEG))
        rows, cols = r1 - r0, c1 - c0
        tr_ = from_origin(-180.0 + c0 / CELLS_PER_DEG, 90.0 - r0 / CELLS_PER_DEG, 1.0 / CELLS_PER_DEG, 1.0 / CELLS_PER_DEG)
        mask = rasterize([(geom, 1)], out_shape=(rows, cols), transform=tr_, fill=0, all_touched=False, dtype="uint8").astype(bool)

        block = np.asarray(lccs[0, r0 * 3:r1 * 3, c0 * 3:c1 * 3], dtype=np.uint8)
        mapped = lut[block]
        n = rows * cols
        blk = mapped.reshape(rows, 3, cols, 3).reshape(n, 9)
        max_class = max(c["id"] for c in legend["classes"])
        counts = np.zeros((n, max_class + 1), dtype=np.int8)
        idx = np.arange(n, dtype=np.int32)
        for i in range(9):
            counts[idx, blk[:, i]] += 1
        winner = (np.argmax(counts[:, 1:], axis=1) + 1).astype(np.uint8).reshape(rows, cols)
        expected = winner[mask]

        # read the committed tile values at the same cells
        tile_vals = np.zeros((rows, cols), dtype=np.uint8)
        seen_tiles = set()
        for trt in range(r0 // TILE, (r1 + TILE - 1) // TILE):
            for tct in range(c0 // TILE, (c1 + TILE - 1) // TILE):
                tid = f"r{trt:02d}c{tct:02d}"
                path = os.path.join(LC_TILES, tid + ".bin")
                if not os.path.exists(path):
                    continue
                seen_tiles.add(tid)
                arr = read_tile(tid)
                lr0, lc0 = trt * TILE - r0, tct * TILE - c0
                hh, ww = arr.shape
                # overlap of the tile with the window
                oy0 = max(0, lr0); oy1 = min(rows, lr0 + hh)
                ox0 = max(0, lc0); ox1 = min(cols, lc0 + ww)
                if oy1 <= oy0 or ox1 <= ox0:
                    continue
                tile_vals[oy0:oy1, ox0:ox1] = arr[oy0 - lr0:oy1 - lr0, ox0 - lc0:ox1 - lc0]
        got = tile_vals[mask]
        diff = got != expected
        print(f"{name} ({admin}): cells={int(mask.sum())} tiles={sorted(seen_tiles)} diffs={int(diff.sum())}")
        if diff.any():
            cells = np.argwhere(mask)[diff]
            for (rr, cc) in cells[:12]:
                grow, gcol = r0 + rr, c0 + cc
                src_blk = block[rr * 3:rr * 3 + 3, cc * 3:cc * 3 + 3]
                print(f"  cell (r{grow},c{gcol}) lon {(-180 + (gcol + 0.5) / 120):.5f} lat {(90 - (grow + 0.5) / 120):.5f}: tile={got[diff][np.where(cells == (rr, cc))[0][0]] if False else tile_vals[rr, cc]} majority={expected[np.argwhere(mask)[:, 0] == rr][0] if False else None}", end="")
                # simpler: recompute expected at this cell
                print(f" recomputed={winner[rr, cc]} src_block={src_blk.tolist()}")
    cci.close()


if __name__ == "__main__":
    main()
