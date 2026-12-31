#!/usr/bin/env python3
"""spot_check_both_sides.py — the pipeline's locked land-cover spot checks,
run against BOTH the committed tiles and the substitute CCI majority."""
import json
import math
import os
import struct
import zlib

import netCDF4
import numpy as np

REPO = "/home/z/my-project/game-v2"
GEO = os.path.join(REPO, "data", "geo")
LEGEND = os.path.join(GEO, "landcover", "legend.json")
LC_TILES = os.path.join(GEO, "landcover", "tiles")
CCI = os.path.join(GEO, "raw", "cci", "land_cover_lccs_class_2020_v2_1_1.nc")
TILE = 600


def read_tile(tid):
    with open(os.path.join(LC_TILES, tid + ".bin"), "rb") as f:
        blob = f.read()
    magic, tr, tc, h, w, mas, nd = struct.unpack("<4sHHHHIi", blob[:20])
    body = zlib.decompress(blob[20:])
    return np.frombuffer(body, dtype=np.uint8).reshape(h, w)


def main():
    legend = json.load(open(LEGEND, encoding="utf-8"))
    lut = np.full(256, 255, dtype=np.uint8)
    src2game = {}
    for c in legend["classes"]:
        for v in c["sourceClasses"]:
            lut[v] = c["id"]
            src2game[v] = c["id"]
    cci = netCDF4.Dataset(CCI)
    lccs = cci.variables["lccs_class"]

    spots = [
        ("Amazon forest", -63.1000, -3.5000, 4),
        ("Sahara bare", 10.0000, 24.0000, 16),
        ("Greenland ice sheet", -41.0000, 72.0000, 17),
        ("Tehran basin", 51.4200, 35.6900, None),
        ("Ganges cropland", 88.0000, 23.5000, None),
    ]
    for label, lon, lat, expect in spots:
        col = int((lon + 180.0) * 120)
        row = int((90.0 - lat) * 120)
        tr, tc = row // TILE, col // TILE
        tid = f"r{tr:02d}c{tc:02d}"
        arr = read_tile(tid)
        tile_v = int(arr[row % TILE, col % TILE])
        # independent majority from the substitute
        r0s, c0s = row * 3, col * 3
        block = np.asarray(lccs[0, r0s:r0s + 3, c0s:c0s + 3], dtype=np.uint8)
        cnt = {}
        for v in block.ravel():
            gid = int(lut[int(v)])
            cnt[gid] = cnt.get(gid, 0) + 1
        best_gid, best_n = 0, 0
        for gid in sorted(cnt):
            if cnt[gid] > best_n:
                best_gid, best_n = gid, cnt[gid]
        ok_tile = (expect is None or tile_v == expect)
        ok_sub = (expect is None or best_gid == expect)
        print(f"{label:22s} tile={tile_v:3d} substitute={best_gid:3d} expected={expect}  tileOK={ok_tile} subOK={ok_sub} block={block.tolist()}")
    cci.close()


if __name__ == "__main__":
    main()
