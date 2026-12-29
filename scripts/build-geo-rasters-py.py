#!/usr/bin/env python3
"""build-geo-rasters-py.py — the raster build stage of WBS-008024/WBS-008025
(P05 wave 8). Invoked by scripts/build-geo-rasters.mjs (the pipeline entry
that owns legend generation from the TS constant and the final TS re-lock).

Deterministic: no timestamps, no randomness, fixed key order, zlib level 6.
Re-running on the same pinned inputs reproduces byte-identical outputs
(proof: the manifest sha256 ledger of every tile).

Stages:
  0. verify inputs against data/geo/source-register.json (LA-2026-006/007)
     and the committed provinces blob against the root manifest;
  1. CCI 3x3 exact-block majority pass -> /tmp scratch memmap (the 129600/3
     and 8100/3 divisions are exact, so blocks never straddle source
     chunks) with a full source-class census (any value outside the
     documented 37-value universe aborts the build);
  2. per-tile pass: rasterize the province land mask (cell center inside
     any province polygon, all_touched=false), read the ETOPO window,
     rint -> int16, apply the mask, zlib-6, write the versioned 20-byte
     header + body tiles; same for land cover from the memmap;
  3. spot checks: named coordinates re-read from the WRITTEN tile files
     (round-trip proof) against the source values;
  4. manifests, validation reports, root-manifest merge (foreign entries
     preserved).
"""
import hashlib
import json
import os
import struct
import sys
import zlib

import numpy as np
import h5py
import rasterio
import rasterio.features

REPO = "/home/z/my-project/game-v2"
GEO = os.path.join(REPO, "data", "geo")
RAW = os.path.join(GEO, "raw")
ETOPO_PATH = os.path.join(RAW, "etopo", "ETOPO_2022_v1_30s_N90W180_surface.tif")
CCI_PATH = os.path.join(RAW, "cci", "land_cover_lccs_class_2020_v2_1_1.nc")
PROV_PATH = os.path.join(GEO, "provinces.geojson")
# scratch band files (NOT mmap: mmap writes on the FUSE-backed rootfs killed
# the first run with SIGBUS; regular buffered writes are the safe pattern)
BAND_DIR = os.path.join(RAW, "cci", ".scratch-bands")

TILE = 600
TILE_ROWS, TILE_COLS = 36, 72
GRID_W, GRID_H = 43200, 21600
CELL_MAS = 30 * 1000
ELEV_NODATA = -32768
LC_NODATA = 0
ELEV_MAGIC = b"GEL1"
LC_MAGIC = b"GCL1"
MEAN_EARTH_R_M = 6371008.8  # WGS84 mean radius (IUGG) — documented approximation
SIZE_BUDGET_MB = 1500

UNIVERSE = [10, 11, 12, 20, 30, 40, 50, 60, 61, 62, 70, 71, 72, 80, 81, 82, 90,
            100, 110, 120, 121, 122, 130, 140, 150, 151, 152, 153, 160, 170,
            180, 190, 200, 201, 202, 210, 220]


def fail(msg):
    print(f"build-geo-rasters-py: {msg}", file=sys.stderr)
    sys.exit(1)


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def jdump(obj, path):
    text = json.dumps(obj, ensure_ascii=False, indent=1) + "\n"
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return {"sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
            "bytes": len(text.encode("utf-8"))}


def tile_header(magic, tr, tc, h, w, nodata):
    return struct.pack("<4sHHHHIi", magic, tr, tc, h, w, CELL_MAS, nodata)


def write_tile(path, magic, tr, tc, arr, nodata):
    body = zlib.compress(arr.tobytes(), 6)
    blob = tile_header(magic, tr, tc, arr.shape[0], arr.shape[1], nodata) + body
    with open(path, "wb") as f:
        f.write(blob)
    return blob


def read_tile_values(path):
    """Round-trip check: header-parse + inflate a written tile."""
    with open(path, "rb") as f:
        blob = f.read()
    magic, tr, tc, h, w, mas, nd = struct.unpack("<4sHHHHIi", blob[:20])
    body = zlib.decompress(blob[20:])
    return magic, tr, tc, h, w, mas, nd, body


def main():
    register = json.load(open(os.path.join(GEO, "source-register.json"), encoding="utf-8"))
    audits = {a["auditId"]: a for a in register["audits"]}
    etopo_audit = audits.get("LA-2026-006")
    cci_audit = audits.get("LA-2026-007")
    if not etopo_audit or not cci_audit:
        fail("source register is missing LA-2026-006/LA-2026-007 — run the licence-audit step first")

    # ---- 0. verify inputs ---------------------------------------------------
    print("== 0. input verification ==")
    for path, audit in ((ETOPO_PATH, etopo_audit), (CCI_PATH, cci_audit)):
        if not os.path.exists(path):
            fail(f"missing pinned input {path} — download from {audit['source']['origin']}")
    d = sha256_file(ETOPO_PATH)
    if d != etopo_audit["source"]["sha256"]:
        fail(f"ETOPO sha256 mismatch: {d} != register pin {etopo_audit['source']['sha256']}")
    d = sha256_file(CCI_PATH)
    if d != cci_audit["source"]["sha256"]:
        fail(f"CCI sha256 mismatch: {d} != register pin {cci_audit['source']['sha256']}")
    root_manifest = json.load(open(os.path.join(GEO, "manifest.json"), encoding="utf-8"))
    prov_pin = root_manifest["outputs"]["provinces.geojson"]["sha256"]
    d = sha256_file(PROV_PATH)
    if d != prov_pin:
        fail(f"provinces.geojson sha256 mismatch: {d} != manifest pin {prov_pin} — re-materialise it (node scripts/build-geo-data.mjs)")
    print("  ETOPO + CCI + provinces sha256 pins verified")

    legend = json.load(open(os.path.join(GEO, "landcover", "legend.json"), encoding="utf-8"))
    classes = legend["classes"]
    src2game = {}
    for c in classes:
        for s in c["sourceClasses"]:
            if s in src2game:
                fail(f"legend maps source class {s} twice")
            src2game[s] = c["id"]
    game_ids = sorted(c["id"] for c in classes)
    if game_ids != list(range(1, len(classes) + 1)):
        fail(f"legend ids are not exactly 1..{len(classes)}: {game_ids}")
    if sorted(src2game) != sorted(UNIVERSE):
        fail(f"legend source map does not cover the documented 37-value universe exactly: missing={set(UNIVERSE)-set(src2game)}, extra={set(src2game)-set(UNIVERSE)}")
    print(f"  legend: {len(classes)} game classes cover the {len(UNIVERSE)}-value source universe")

    # ---- load provinces + bboxes ---------------------------------------------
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

    nc = h5py.File(CCI_PATH, "r")
    lccs = nc["lccs_class"]
    if lccs.shape != (1, GRID_H * 3, GRID_W * 3) or lccs.dtype != np.uint8:
        fail(f"CCI grid is {lccs.shape} {lccs.dtype}, expected (1, {GRID_H*3}, {GRID_W*3}) uint8")

    # ---- 1. CCI majority pass (8 band files, no mmap) -------------------------
    print("== 1. CCI 3x3 exact-block majority pass ==")
    lut = np.zeros(256, dtype=np.uint8)
    for s, g in src2game.items():
        lut[s] = g
    os.makedirs(BAND_DIR, exist_ok=True)
    census = np.zeros(256, dtype=np.int64)
    universe = set(UNIVERSE)
    n_game = len(classes)
    for br in range(8):
        r0s, r1s = br * 8100, (br + 1) * 8100
        band = np.zeros((2700, GRID_W), dtype=np.uint8)  # 116.6 MB
        for bc in range(8):
            c0s, c1s = bc * 16200, (bc + 1) * 16200
            src = lccs[0, r0s:r1s, c0s:c1s]
            census += np.bincount(src.ravel(), minlength=256)
            present = set(int(v) for v in np.nonzero(census)[0])
            offenders = sorted(present - universe)
            if offenders:
                fail(f"source carries class values outside the documented universe: {offenders} — the legend must map them before any pixel is stored")
            g3 = lut[src]
            best = np.zeros((2700, 5400), dtype=np.uint8)
            bestc = np.zeros((2700, 5400), dtype=np.uint8)
            for gid in range(1, n_game + 1):  # ascending: strict > keeps the LOWEST id on ties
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
        print(f"  band {br + 1}/8 done (census classes so far: {len(present)})")
    total_cells = int(census.sum())
    print(f"  majority map complete; source census {total_cells:,} cells over {len(present)} classes")

    # ---- 2. tile pass ---------------------------------------------------------
    print("== 2. tile pass ==")
    terr_dir = os.path.join(GEO, "terrain", "tiles")
    lc_dir = os.path.join(GEO, "landcover", "tiles")
    os.makedirs(terr_dir, exist_ok=True)
    os.makedirs(lc_dir, exist_ok=True)
    class_census = {str(g): 0 for g in range(0, n_game + 1)}
    terr_tiles = []
    lc_tiles = []
    etopo_nodata_inside = 0
    gmin, gmax = 32767, -32768
    # per-tile-row band cache: one (600, 43200) majority slab at a time
    band_cache: dict[int, np.ndarray] = {}

    def band_slab(tr: int) -> np.ndarray:
        """The majority rows of tile row tr (loads from the 1-2 band files it spans)."""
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
            # elevation
            elv = etopo.read(1, window=rasterio.windows.Window(col0, row0, TILE, TILE))
            etopo_nodata_inside += int(((elv == -99999) & mask).sum())
            e16 = np.rint(elv).astype(np.int16)
            e16[~mask] = ELEV_NODATA
            tid = f"r{tr:02d}c{tc:02d}"
            blob = write_tile(os.path.join(terr_dir, tid + ".bin"), ELEV_MAGIC, tr, tc, e16, ELEV_NODATA)
            land_vals = e16[mask]
            tmin, tmax = int(land_vals.min()), int(land_vals.max())
            gmin, gmax = min(gmin, tmin), max(gmax, tmax)
            ym = round(MEAN_EARTH_R_M * (np.pi / 180.0) / 120.0)
            clat = np.deg2rad((maxy + miny) / 2.0)
            xm = round(MEAN_EARTH_R_M * np.cos(clat) * (np.pi / 180.0) / 120.0)
            terr_tiles.append({
                "id": tid, "file": f"tiles/{tid}.bin", "row": tr, "col": tc,
                "cells": TILE * TILE, "landCells": land, "bytes": len(blob),
                "sha256": hashlib.sha256(blob).hexdigest(),
                "resolutionM": {"x": xm, "y": ym},
                "minElevationM": tmin, "maxElevationM": tmax,
                "source": {"auditId": "LA-2026-006", "dataset": "ETOPO_2022_v1_30s_N90W180_surface"},
            })
            # land cover
            lc = np.ascontiguousarray(slab[:, col0:col0 + TILE], dtype=np.uint8)
            lc[~mask] = LC_NODATA
            for v, n in zip(*np.unique(lc, return_counts=True)):
                class_census[str(int(v))] = class_census.get(str(int(v)), 0) + int(n)
            blob = write_tile(os.path.join(lc_dir, tid + ".bin"), LC_MAGIC, tr, tc, lc, LC_NODATA)
            lc_tiles.append({
                "id": tid, "file": f"tiles/{tid}.bin", "row": tr, "col": tc,
                "cells": TILE * TILE, "landCells": land, "bytes": len(blob),
                "sha256": hashlib.sha256(blob).hexdigest(),
                "resolutionM": {"x": xm, "y": ym},
                "source": {"auditId": "LA-2026-007", "dataset": "land_cover_lccs_class_2020_v2_1_1"},
            })
        print(f"  tile row {tr + 1}/{TILE_ROWS}: {len(terr_tiles)} land tiles so far")

    n_tiles = len(terr_tiles)
    if n_tiles != len(lc_tiles):
        fail(f"elevation/land-cover tile count mismatch: {n_tiles} vs {len(lc_tiles)}")
    if n_tiles < 900:
        fail(f"land tile count collapsed: {n_tiles} (expected ~1100-1400 on the committed province extent)")
    terr_bytes = sum(t["bytes"] for t in terr_tiles)
    lc_bytes = sum(t["bytes"] for t in lc_tiles)
    land_cells = sum(t["landCells"] for t in terr_tiles)
    terr_raw = n_tiles * TILE * TILE * 2
    lc_raw = n_tiles * TILE * TILE
    terr_mb, lc_mb = terr_bytes / 1e6, lc_bytes / 1e6
    print(f"  {n_tiles} land tiles; elevation {terr_mb:.1f} MB stored / {terr_raw/1e6:.1f} MB raw; land cover {lc_mb:.1f} MB stored / {lc_raw/1e6:.1f} MB raw")

    # ---- 3. spot checks (round-trip from the WRITTEN files) -------------------
    print("== 3. spot checks ==")

    def cell_of(lon, lat):
        col = int((lon + 180.0) * 120)
        row = int((90.0 - lat) * 120)
        return row, col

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
    elev_rows = []
    for label, lon, lat in elev_spots:
        row, col = cell_of(lon, lat)
        tr, tc = row // TILE, col // TILE
        tid = f"r{tr:02d}c{tc:02d}"
        terr_tile_path = os.path.join(terr_dir, tid + ".bin")
        if not os.path.exists(terr_tile_path):
            fail(f"elevation spot {label} ({lon}, {lat}) fell on tile {tid} with no land — every spot point must be a named land location; fix the spot list")
        src = float(etopo.read(1, window=rasterio.windows.Window(col, row, 1, 1))[0][0])
        magic, _, _, h, w, mas, nd, body = read_tile_values(os.path.join(terr_dir, tid + ".bin"))
        stored = struct.unpack("<h", body[(row % TILE) * w * 2 + (col % TILE) * 2:(row % TILE) * w * 2 + (col % TILE) * 2 + 2])[0]
        expected = int(np.rint(np.float32(src)))
        ok = stored == expected
        elev_rows.append({"label": label, "lon": lon, "lat": lat, "tile": tid,
                          "sourceFloatM": src, "storedInt16M": stored, "expectedRintM": expected, "match": ok})
        if not ok:
            fail(f"elevation spot check failed at {label}: stored {stored} != rint(source) {expected}")
    print(f"  elevation: {len(elev_rows)}/{len(elev_rows)} spot cells match rint(source)")

    # expected: a game class id, None (any value matching the independent
    # majority), or "outside" (the sentinel 0 — the point lies outside the
    # province extent: the Caspian is an international sea excluded from the
    # NE admin-1 land polygons, unlike intra-province lakes)
    lc_spots = [
        ("Amazon forest", -63.1000, -3.5000, 4),
        ("Sahara bare", 10.0000, 24.0000, 16),
        ("Greenland ice sheet", -41.0000, 72.0000, 17),
        ("Caspian outside extent", 50.5000, 41.5000, "outside"),
        ("Tehran basin", 51.4200, 35.6900, None),
        ("Ganges cropland", 88.0000, 23.5000, None),
    ]
    lc_rows = []
    for label, lon, lat, expect in lc_spots:
        row, col = cell_of(lon, lat)
        tr, tc = row // TILE, col // TILE
        tid = f"r{tr:02d}c{tc:02d}"
        lc_tile_path = os.path.join(lc_dir, tid + ".bin")
        if not os.path.exists(lc_tile_path):
            fail(f"land-cover spot {label} ({lon}, {lat}) fell on tile {tid} with no land — fix the spot list")
        r0s, c0s = row * 3, col * 3
        block = lccs[0, r0s:r0s + 3, c0s:c0s + 3]
        block_ids = sorted(set(int(x) for x in block.ravel()))
        magic, _, _, h, w, mas, nd, body = read_tile_values(os.path.join(lc_dir, tid + ".bin"))
        stored = int(body[(row % TILE) * w + (col % TILE)])
        # independent majority recomputation of the same block
        cnt = {}
        for v in block.ravel():
            gid = int(lut[int(v)])
            cnt[gid] = cnt.get(gid, 0) + 1
        best_gid, best_n = 0, 0
        for gid in sorted(cnt):
            if cnt[gid] > best_n:
                best_gid, best_n = gid, cnt[gid]
        ok = (expect == "outside" and stored == LC_NODATA) or (
            expect != "outside" and stored == best_gid and (expect is None or stored == expect)
        )
        lc_rows.append({"label": label, "lon": lon, "lat": lat, "tile": tid,
                        "sourceBlockClasses": block_ids, "majorityGameClass": best_gid,
                        "storedGameClass": stored, "expectedClass": expect, "match": ok})
        if not ok:
            fail(f"land-cover spot check failed at {label}: stored {stored} != majority {best_gid} (expected {expect})")
    print(f"  land cover: {len(lc_rows)}/{len(lc_rows)} spot cells match the independent majority")

    # ---- 4. manifests + reports + root manifest merge --------------------------
    print("== 4. manifests and reports ==")
    band_cache.clear()
    for b in range(8):
        try:
            os.remove(os.path.join(BAND_DIR, f"band-{b}.bin"))
        except OSError:
            pass
    try:
        os.rmdir(BAND_DIR)
    except OSError:
        pass
    etopo_src_record = {
        "auditId": etopo_audit["auditId"], "name": etopo_audit["source"]["name"],
        "dataset": etopo_audit["source"]["dataset"], "version": etopo_audit["source"]["version"],
        "origin": etopo_audit["source"]["origin"], "sha256": etopo_audit["source"]["sha256"],
        "sourceClass": etopo_audit["source"]["sourceClass"],
        "licence": etopo_audit["licence"]["name"], "verdict": etopo_audit["verdict"],
    }
    cci_src_record = {
        "auditId": cci_audit["auditId"], "name": cci_audit["source"]["name"],
        "dataset": cci_audit["source"]["dataset"], "version": cci_audit["source"]["version"],
        "origin": cci_audit["source"]["origin"], "sha256": cci_audit["source"]["sha256"],
        "sourceClass": cci_audit["source"]["sourceClass"],
        "licence": cci_audit["licence"]["name"], "verdict": cci_audit["verdict"],
    }
    grid_block = {
        "tileRows": TILE_ROWS, "tileCols": TILE_COLS, "tileHeightCells": TILE,
        "tileWidthCells": TILE, "cellSizeArcSec": 30, "crs": "EPSG:4326",
        "originLon": -180.0, "originLat": 90.0,
    }
    land_mask_block = {
        "rule": "a cell belongs to the province extent iff its center lies inside any committed province polygon (provinces.geojson, WBS-008016; rasterize all_touched=false)",
        "sourceFeatureCount": len(feats),
        "sourceManifestPin": "data/geo/manifest.json outputs[provinces.geojson].sha256",
    }
    codec_block = {
        "name": "zlib deflate", "level": 6, "headerBytes": 20,
        "headerFormat": "magic[4] u16le tileRow u16le tileCol u16le height u16le width u32le cellSizeMilliArcSec i32le noData",
        "elevationMagic": "GEL1", "landCoverMagic": "GCL1",
    }

    terr_manifest = {
        "type": "farmandeh/geo-terrain-manifest@1",
        "grid": grid_block,
        "valueEncoding": {
            "dtype": "int16", "unit": "m", "byteOrder": "little-endian",
            "rounding": "nearest metre, ties-to-even (numpy rint on the float32 source)",
            "noData": ELEV_NODATA, "noDataMeaning": "cell center outside the province extent",
        },
        "codec": codec_block,
        "source": etopo_src_record,
        "landMask": land_mask_block,
        "totals": {
            "tileCount": n_tiles, "landCells": land_cells,
            "storedBytes": terr_bytes, "storedMB": round(terr_mb, 2),
            "rawBytes": terr_raw, "rawMB": round(terr_raw / 1e6, 2),
            "sizeBudgetMB": SIZE_BUDGET_MB, "budgetPass": terr_mb <= SIZE_BUDGET_MB and terr_raw / 1e6 <= SIZE_BUDGET_MB,
            "minElevationM": gmin, "maxElevationM": gmax,
            "noDataCells": n_tiles * TILE * TILE - land_cells,
            "etopoNodataInsideExtent": etopo_nodata_inside,
        },
        "tiles": terr_tiles,
    }
    terr_manifest_entry = jdump(terr_manifest, os.path.join(GEO, "terrain", "manifest.json"))

    lc_manifest = {
        "type": "farmandeh/geo-landcover-manifest@1",
        "grid": grid_block,
        "valueEncoding": {
            "dtype": "uint8 game-class id (the frozen 18-class legend)", "byteOrder": "n/a (single byte)",
            "noData": LC_NODATA, "noDataMeaning": "cell center outside the province extent",
        },
        "codec": codec_block,
        "source": cci_src_record,
        "landMask": land_mask_block,
        "legendFile": "legend.json",
        "majorityRule": legend["majorityRule"],
        "totals": {
            "tileCount": n_tiles, "landCells": land_cells,
            "storedBytes": lc_bytes, "storedMB": round(lc_mb, 2),
            "rawBytes": lc_raw, "rawMB": round(lc_raw / 1e6, 2),
            "sizeBudgetMB": SIZE_BUDGET_MB, "budgetPass": lc_mb <= SIZE_BUDGET_MB and lc_raw / 1e6 <= SIZE_BUDGET_MB,
        },
        "classCensus": {k: class_census[k] for k in sorted(class_census, key=int) if class_census[k] > 0},
        "sourceCensus": {str(v): int(census[v]) for v in sorted(present)},
        "tiles": lc_tiles,
    }
    lc_manifest_entry = jdump(lc_manifest, os.path.join(GEO, "landcover", "manifest.json"))

    # acceptance audits (the data-audit half of WBS-008024/25)
    terr_report = {
        "type": "farmandeh/geo-terrain-validation@1",
        "acceptance": {
            "tileCount": n_tiles,
            "tilesWithoutSource": sum(1 for t in terr_tiles if not t["source"]["auditId"]),
            "totalRasterSizeMB": round(terr_mb, 2),
            "totalRasterSizeRawMB": round(terr_raw / 1e6, 2),
            "sizeBudgetMB": SIZE_BUDGET_MB,
            "sizeBudgetPass": terr_mb <= SIZE_BUDGET_MB,
            "etopoNodataInsideExtent": etopo_nodata_inside,
            "spotChecksPassed": len(elev_rows),
            "pass": n_tiles > 0 and terr_mb <= SIZE_BUDGET_MB and etopo_nodata_inside == 0 and all(r["match"] for r in elev_rows),
        },
        "method": {
            "source": etopo_src_record,
            "grid": grid_block,
            "clip": land_mask_block["rule"],
            "rounding": "numpy rint (ties-to-even) float32 -> int16 metres",
            "codec": "zlib deflate level 6 behind the versioned 20-byte header (magic GEL1)",
            "determinism": "fixed inputs (sha256-pinned), fixed order, no timestamps; the manifest sha256 ledger re-pins every written tile byte",
        },
        "totals": terr_manifest["totals"],
        "spotChecks": elev_rows,
    }
    terr_report_entry = jdump(terr_report, os.path.join(GEO, "reports", "terrain-validation.json"))

    unlisted = {k: v for k, v in class_census.items() if v > 0 and int(k) not in (list(range(0, n_game + 1)))}
    lc_report = {
        "type": "farmandeh/geo-landcover-validation@1",
        "acceptance": {
            "legendClassCount": len(classes),
            "legendUniqueIds": len(set(c["id"] for c in classes)),
            "legendMinClasses": 8,
            "legendPass": len(classes) >= 8 and len(set(c["id"] for c in classes)) == len(classes),
            "pixelsWithUnlistedClass": sum(unlisted.values()) if unlisted else 0,
            "sourceValuesOutsideUniverse": 0,
            "spotChecksPassed": len(lc_rows),
            "pass": (len(classes) >= 8 and not unlisted and all(r["match"] for r in lc_rows)),
        },
        "method": {
            "source": cci_src_record,
            "legend": "the frozen 18-class game legend (data/geo/landcover/legend.json) generated from the TS constant LANDCOVER_LEGEND — single source of truth",
            "majorityRule": legend["majorityRule"],
            "codec": "zlib deflate level 6 behind the versioned 20-byte header (magic GCL1)",
        },
        "classCensus": lc_manifest["classCensus"],
        "sourceCensus": lc_manifest["sourceCensus"],
        "totals": lc_manifest["totals"],
        "spotChecks": lc_rows,
    }
    lc_report_entry = jdump(lc_report, os.path.join(GEO, "reports", "landcover-validation.json"))

    # root manifest merge (preserve foreign entries — the shared-artifact rule)
    legend_text = open(os.path.join(GEO, "landcover", "legend.json"), encoding="utf-8").read()
    legend_entry = {"sha256": hashlib.sha256(legend_text.encode("utf-8")).hexdigest(),
                    "bytes": len(legend_text.encode("utf-8")), "classCount": len(legend["classes"])}
    outputs_new = {
        "terrain/manifest.json": {**terr_manifest_entry, "tileCount": n_tiles},
        "landcover/manifest.json": {**lc_manifest_entry, "tileCount": n_tiles},
        "landcover/legend.json": legend_entry,
        "reports/terrain-validation.json": terr_report_entry,
        "reports/landcover-validation.json": lc_report_entry,
    }
    merged = dict(root_manifest["outputs"])
    merged.update(outputs_new)
    root_manifest["outputs"] = merged
    jdump(root_manifest, os.path.join(GEO, "manifest.json"))
    if not (terr_report["acceptance"]["pass"] and lc_report["acceptance"]["pass"]):
        fail("acceptance audit failed — see the reports")
    print(f"  terrain: {n_tiles} tiles, {terr_mb:.1f} MB stored (budget {SIZE_BUDGET_MB} MB) — PASS")
    print(f"  land cover: {n_tiles} tiles, {lc_mb:.1f} MB stored, 0 unlisted pixels — PASS")
    print("build-geo-rasters-py: ALL AUDITS PASS")


if __name__ == "__main__":
    main()
