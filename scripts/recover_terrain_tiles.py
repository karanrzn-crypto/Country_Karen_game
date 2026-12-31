#!/usr/bin/env python3
"""recover_terrain_tiles.py — byte-identical recovery of the (gitignored)
data/geo/terrain/tiles/ directory after the working-tree loss of 2026-12-30.

The land-cover raster (tiles + manifest + reports) is committed, and the
terrain manifest with its full per-tile sha256 ledger is committed too —
only the terrain tile BINARIES (283 MB, untracked by policy, FND-P5) were
lost together with the raw ETOPO/CCI inputs. This script re-derives the
terrain tiles from the re-downloaded pinned ETOPO input using EXACTLY the
tile-pass logic of scripts/build-geo-rasters-py.py (same header, same
zlib-6, same land-mask rule, same rounding) and then verifies every tile
against the committed manifest ledger — a 1433/1433 sha256 match is proof
of a byte-identical recovery. It needs NO CCI input: the land-cover half
of the pipeline is already materialised and pinned in git.

Exit 0 = every tile matches its pin; non-zero = first failure or mismatch.
"""
import hashlib
import json
import os
import struct
import sys
import zlib

import numpy as np
import rasterio
import rasterio.features
import rasterio.windows

REPO = "/home/z/my-project/game-v2"
GEO = os.path.join(REPO, "data", "geo")
ETOPO_PATH = os.path.join(GEO, "raw", "etopo", "ETOPO_2022_v1_30s_N90W180_surface.tif")
PROV_PATH = os.path.join(GEO, "provinces.geojson")
TERR_MANIFEST = os.path.join(GEO, "terrain", "manifest.json")
TERR_DIR = os.path.join(GEO, "terrain", "tiles")

TILE = 600
TILE_ROWS, TILE_COLS = 36, 72
GRID_W, GRID_H = 43200, 21600
CELL_MAS = 30 * 1000
ELEV_NODATA = -32768
ELEV_MAGIC = b"GEL1"
MEAN_EARTH_R_M = 6371008.8


def fail(msg):
    print(f"recover_terrain_tiles: {msg}", file=sys.stderr)
    sys.exit(1)


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def tile_header(magic, tr, tc, h, w, nodata):
    return struct.pack("<4sHHHHIi", magic, tr, tc, h, w, CELL_MAS, nodata)


def write_tile(path, magic, tr, tc, arr, nodata):
    body = zlib.compress(arr.tobytes(), 6)
    blob = tile_header(magic, tr, tc, arr.shape[0], arr.shape[1], nodata) + body
    with open(path, "wb") as f:
        f.write(blob)
    return blob


def read_tile_values(path):
    with open(path, "rb") as f:
        blob = f.read()
    magic, tr, tc, h, w, mas, nd = struct.unpack("<4sHHHHIi", blob[:20])
    body = zlib.decompress(blob[20:])
    return magic, tr, tc, h, w, mas, nd, body


def cell_of(lon, lat):
    col = int((lon + 180.0) * 120)
    row = int((90.0 - lat) * 120)
    return row, col


def main():
    # ---- 0. verify the pinned ETOPO input + provinces -------------------------
    print("== 0. input verification ==")
    register = json.load(open(os.path.join(GEO, "source-register.json"), encoding="utf-8"))
    audits = {a["auditId"]: a for a in register["audits"]}
    etopo_audit = audits.get("LA-2026-006")
    if not etopo_audit:
        fail("source register is missing LA-2026-006")
    if not os.path.exists(ETOPO_PATH):
        fail(f"missing pinned input {ETOPO_PATH} — wait for the ETOPO download to finish")
    d = sha256_file(ETOPO_PATH)
    if d != etopo_audit["source"]["sha256"]:
        fail(f"ETOPO sha256 mismatch: {d} != register pin {etopo_audit['source']['sha256']}")
    root_manifest = json.load(open(os.path.join(GEO, "manifest.json"), encoding="utf-8"))
    prov_pin = root_manifest["outputs"]["provinces.geojson"]["sha256"]
    d = sha256_file(PROV_PATH)
    if d != prov_pin:
        fail(f"provinces.geojson sha256 mismatch: {d} != manifest pin {prov_pin}")
    terr_manifest = json.load(open(TERR_MANIFEST, encoding="utf-8"))
    if terr_manifest["type"] != "farmandeh/geo-terrain-manifest@1":
        fail(f"unexpected terrain manifest type {terr_manifest['type']}")
    ledger = {t["id"]: t for t in terr_manifest["tiles"]}
    if len(ledger) != len(terr_manifest["tiles"]):
        fail("terrain manifest has duplicate tile ids")
    print(f"  ETOPO + provinces pins verified; ledger has {len(ledger)} tiles")

    # ---- load provinces + bboxes (identical to the pipeline) ------------------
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

    etopo = rasterio.open(ETOPO_PATH)
    if etopo.width != GRID_W or etopo.height != GRID_H or etopo.count != 1:
        fail(f"ETOPO grid is {etopo.width}x{etopo.height}x{etopo.count}, expected {GRID_W}x{GRID_H}x1")
    t = etopo.transform
    if abs(t.a - 1 / 120) > 1e-12 or abs(t.e + 1 / 120) > 1e-12 or abs(t.c + 180) > 1e-9 or abs(t.f - 90) > 1e-9:
        fail(f"ETOPO transform unexpected: {t}")

    # ---- 1. tile pass (terrain only) ------------------------------------------
    print("== 1. terrain tile pass ==")
    os.makedirs(TERR_DIR, exist_ok=True)
    written = {}
    mismatched = []
    gmin, gmax = 32767, -32768
    etopo_nodata_inside = 0

    for tr in range(TILE_ROWS):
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
            elv = etopo.read(1, window=rasterio.windows.Window(col0, row0, TILE, TILE))
            etopo_nodata_inside += int(((elv == -99999) & mask).sum())
            e16 = np.rint(elv).astype(np.int16)
            e16[~mask] = ELEV_NODATA
            tid = f"r{tr:02d}c{tc:02d}"
            blob = write_tile(os.path.join(TERR_DIR, tid + ".bin"), ELEV_MAGIC, tr, tc, e16, ELEV_NODATA)
            land_vals = e16[mask]
            tmin, tmax = int(land_vals.min()), int(land_vals.max())
            gmin, gmax = min(gmin, tmin), max(gmax, tmax)
            written[tid] = {
                "bytes": len(blob),
                "sha256": hashlib.sha256(blob).hexdigest(),
                "landCells": land,
                "minElevationM": tmin,
                "maxElevationM": tmax,
            }
            pin = ledger.get(tid)
            if pin is None:
                mismatched.append((tid, "tile not in the committed ledger (extra)"))
                continue
            if pin["sha256"] != written[tid]["sha256"]:
                mismatched.append((tid, f"sha256 {written[tid]['sha256'][:16]}... != pin {pin['sha256'][:16]}..."))
            elif pin["bytes"] != written[tid]["bytes"]:
                mismatched.append((tid, f"bytes {written[tid]['bytes']} != pin {pin['bytes']}"))
            elif pin["landCells"] != land:
                mismatched.append((tid, f"landCells {land} != pin {pin['landCells']}"))
        print(f"  tile row {tr + 1}/{TILE_ROWS}: {len(written)} land tiles so far, {len(mismatched)} mismatches", flush=True)

    print(f"  {len(written)} land tiles written ({sum(w['bytes'] for w in written.values()) / 1e6:.2f} MB stored)")

    # ---- 2. ledger completeness ------------------------------------------------
    print("== 2. ledger verification ==")
    missing = sorted(set(ledger) - set(written))
    extra = sorted(set(written) - set(ledger))
    if missing:
        fail(f"{len(missing)} ledger tiles were not regenerated (first: {missing[:5]}) — land-mask rule diverged")
    if extra:
        fail(f"{len(extra)} written tiles are outside the ledger (first: {extra[:5]}) — land-mask rule diverged")
    if mismatched:
        for tid, why in mismatched[:10]:
            print(f"  MISMATCH {tid}: {why}", file=sys.stderr)
        fail(f"{len(mismatched)} tiles disagree with the committed sha256 ledger")
    tot = terr_manifest["totals"]
    if tot["tileCount"] != len(written):
        fail(f"tile count {len(written)} != manifest totals {tot['tileCount']}")
    land_cells = sum(w["landCells"] for w in written.values())
    if land_cells != tot["landCells"]:
        fail(f"land cells {land_cells} != manifest totals {tot['landCells']}")
    if gmin != tot["minElevationM"] or gmax != tot["maxElevationM"]:
        fail(f"global elevation range {gmin}/{gmax} != manifest totals {tot['minElevationM']}/{tot['maxElevationM']}")
    if etopo_nodata_inside != tot["etopoNodataInsideExtent"]:
        fail(f"etopo nodata inside extent {etopo_nodata_inside} != {tot['etopoNodataInsideExtent']}")
    print(f"  1433-tile ledger: ALL sha256/bytes/landCells/min/max match the committed pins")
    print(f"  land cells {land_cells:,}; range {gmin}/{gmax} m; etopo nodata inside extent {etopo_nodata_inside}")

    # ---- 3. spot checks (round-trip from the WRITTEN files) --------------------
    print("== 3. elevation spot checks ==")
    elev_spots = [
        ("Everest summit cone", 86.9250, 27.9881),
        ("Damavand", 52.1094, 35.9550),
        ("Dead Sea shore", 35.4700, 31.5500),
        ("Mont Blanc", 6.8652, 45.8326),
        ("Kilimanjaro", 37.3556, -3.0674),
        ("Aconcagua", -70.0114, -32.6532),
        ("Tehran", 51.4200, 35.6900),
        ("Uluru", 131.0363, -25.3444),
    ]
    for label, lon, lat in elev_spots:
        row, col = cell_of(lon, lat)
        tr, tc = row // TILE, col // TILE
        tid = f"r{tr:02d}c{tc:02d}"
        terr_tile_path = os.path.join(TERR_DIR, tid + ".bin")
        if not os.path.exists(terr_tile_path):
            fail(f"elevation spot {label} ({lon}, {lat}) fell on tile {tid} with no land")
        src = float(etopo.read(1, window=rasterio.windows.Window(col, row, 1, 1))[0][0])
        magic, _, _, h, w, mas, nd, body = read_tile_values(terr_tile_path)
        stored = struct.unpack("<h", body[(row % TILE) * w * 2 + (col % TILE) * 2:(row % TILE) * w * 2 + (col % TILE) * 2 + 2])[0]
        expected = int(np.rint(np.float32(src)))
        if stored != expected:
            fail(f"elevation spot check failed at {label}: stored {stored} != rint(source) {expected}")
        print(f"  ok {label}: stored {stored} == rint(source) {expected}")
    print(f"  elevation: {len(elev_spots)}/{len(elev_spots)} spot cells match rint(source)")

    print("\nrecover_terrain_tiles: ALL AUDITS PASS — byte-identical to the committed ledger")


if __name__ == "__main__":
    main()
