#!/usr/bin/env python3
"""
scripts/make_sample_reference.py — the independent reference fixture for the
WBS-008053 sampling acceptance (P05 wave 9).

Writes packages/sim-data/geo/tests/fixtures/sample-reference.json:

  - 100 coordinates (60 sampled / 20 tile-absent / 5 sentinel / 15
    out-of-grid) with the EXPECTED point-sample outcome for each, computed
    directly from the pinned RAW sources — rasterio windowed ETOPO reads,
    the 3x3 block majority recomputed from the CCI NetCDF, and per-tile
    cell-centre land masks via rasterio. Nothing on this path reads the
    committed tile binaries or the TypeScript sampler under test
    (acceptance: "point queries match reference values at 100 of 100 test
    coordinates; 100% of coordinates outside raster extent return an
    explicit unknown").

  - 10 provinces (small, globally spread, committed neIds) with the expected
    aggregates — mean/min/max elevation and land-cover class shares over the
    same cell-centre rule (acceptance: "province aggregates match reference
    within 1% (proposed) for 10 provinces").

Determinism: coordinate selection is manifest-driven with fixed strides,
the province list is fixed, there is no clock and no randomness — re-running
on the same pinned inputs reproduces a byte-identical fixture.

Usage: python3 scripts/make_sample_reference.py   (repo root; raw inputs of
LA-2026-006/LA-2026-007 and the committed provinces must be materialised)
"""
import json
import math
import os
import sys

import netCDF4
import numpy as np
import rasterio
import rasterio.windows
from rasterio.features import rasterize
from rasterio.transform import from_origin

ETOPO = "data/geo/raw/etopo/ETOPO_2022_v1_30s_N90W180_surface.tif"
CCI = "data/geo/raw/cci/land_cover_lccs_class_2020_v2_1_1.nc"
PROVINCES = "data/geo/provinces.geojson"
LEGEND = "data/geo/landcover/legend.json"
LC_MANIFEST = "data/geo/landcover/manifest.json"
OUT = "packages/sim-data/geo/tests/fixtures/sample-reference.json"

PROVINCE_SELECTION = [
    ("Monaco", "Monaco"),
    ("Isle of Man", "Isle of Man"),
    ("Gibraltar", "Gibraltar"),
    ("Berlin", "Germany"),
    ("Hamburg", "Germany"),
    ("Bremen", "Germany"),
    ("Australian Capital Territory", "Australia"),
    ("District of Columbia", "United States of America"),
    ("Qom", "Iran"),
    ("Alborz", "Iran"),
]

CELLS_PER_DEG = 120
GLOBAL_ROWS = 21600
GLOBAL_COLS = 43200
TILE_CELLS = 600
TILE_DEG = 5.0


def log(msg):
    sys.stderr.write(f"[sample-ref] {msg}\n")
    sys.stderr.flush()


def cell_lonlat(row, col):
    return -180.0 + (col + 0.5) / CELLS_PER_DEG, 90.0 - (row + 0.5) / CELLS_PER_DEG


def main():
    for p in (ETOPO, CCI, PROVINCES, LEGEND, LC_MANIFEST):
        if not os.path.exists(p):
            sys.exit(f"make-sample-reference: missing input {p}")
    with open(PROVINCES, "r", encoding="utf-8") as fh:
        prov = json.load(fh)
    features = prov["features"]
    with open(LEGEND, "r", encoding="utf-8") as fh:
        legend = json.load(fh)
    with open(LC_MANIFEST, "r", encoding="utf-8") as fh:
        lc_manifest = json.load(fh)

    # the 256-entry LUT from the frozen legend (the TS constant, emitted)
    lut = np.full(256, 255, dtype=np.uint8)
    for c in legend["classes"]:
        for v in c["sourceClasses"]:
            lut[v] = c["id"]
    max_class = max(c["id"] for c in legend["classes"])

    # per-feature bboxes (the same tile-culling the raster build uses)
    def bbox_of(geom):
        xs, ys = [], []

        def walk(coords):
            if isinstance(coords[0], (int, float)):
                xs.append(coords[0])
                ys.append(coords[1])
            else:
                for c in coords:
                    walk(c)

        walk(geom["coordinates"])
        return (min(xs), min(ys), max(xs), max(ys))

    feats = []
    for f in features:
        if f["geometry"] is None:
            continue
        feats.append({"geom": f["geometry"], "bbox": bbox_of(f["geometry"]), "props": f["properties"]})
    log(f"{len(feats)} geometries loaded")

    def tile_land_mask(tr, tc):
        """The 600x600 cell-centre land mask of tile row/col (rasterize ONCE)."""
        lon0 = -180.0 + tc * TILE_DEG
        lat1 = 90.0 - tr * TILE_DEG
        minx, miny, maxx, maxy = lon0, lat1 - TILE_DEG, lon0 + TILE_DEG, lat1
        sel = [f["geom"] for f in feats
               if not (f["bbox"][2] < minx or f["bbox"][0] > maxx or f["bbox"][3] < miny or f["bbox"][1] > maxy)]
        if not sel:
            return np.zeros((TILE_CELLS, TILE_CELLS), dtype=bool)
        transform = from_origin(minx, maxy, 1.0 / CELLS_PER_DEG, 1.0 / CELLS_PER_DEG)
        return rasterize([(g, 1) for g in sel], out_shape=(TILE_CELLS, TILE_CELLS),
                         transform=transform, fill=0, dtype="uint8", all_touched=False).astype(bool)

    eto = rasterio.open(ETOPO)
    cci = netCDF4.Dataset(CCI)
    lccs = cci.variables["lccs_class"]

    def etopo_value(row, col):
        return float(eto.read(1, window=rasterio.windows.Window(col, row, 1, 1))[0, 0])

    def cci_majority(row, col):
        """3x3 exact-block majority of the MAPPED classes; ties to the lowest id."""
        r0, c0 = row * 3, col * 3
        block = np.asarray(lccs[0, r0:r0 + 3, c0:c0 + 3], dtype=np.uint8)
        mapped = lut[block].ravel()
        if np.any(mapped == 255):
            bad = sorted({int(v) for v in block.ravel()[mapped == 255]})
            sys.exit(f"make-sample-reference: CCI block at cell ({row},{col}) carries unmapped values {bad}")
        counts = np.bincount(mapped, minlength=max_class + 1)
        return int(np.argmax(counts[1:]) + 1)

    # ---- 60 sampled coordinates (manifest-driven stride, first land cell) ----
    tiles = lc_manifest["tiles"]
    stride = max(1, len(tiles) // 60)
    picked = [tiles[i] for i in range(0, len(tiles), stride)][:60]
    coordinates = []
    for i, t in enumerate(picked):
        mask = tile_land_mask(t["row"], t["col"])
        if not mask.any():
            sys.exit(f"make-sample-reference: tile {t['id']} has landCells={t['landCells']} but the mask is empty")
        flat_order = (i * 977) % (TILE_CELLS * TILE_CELLS)
        for k in range(TILE_CELLS * TILE_CELLS):
            idx = (flat_order + k) % (TILE_CELLS * TILE_CELLS)
            if mask.flat[idx]:
                break
        r = t["row"] * TILE_CELLS + idx // TILE_CELLS
        c = t["col"] * TILE_CELLS + idx % TILE_CELLS
        lon, lat = cell_lonlat(r, c)
        coordinates.append({
            "kind": "sampled",
            "lon": round(lon, 7),
            "lat": round(lat, 7),
            "cellRow": r,
            "cellCol": c,
            "tileId": t["id"],
            "expectedElevationM": int(np.rint(etopo_value(r, c))),
            "expectedLandCoverClassId": cci_majority(r, c),
        })
    log("60 sampled coordinates derived")

    # ---- 20 tile-absent coordinates (grid positions not in the manifest) ----
    have = {t["id"] for t in tiles}
    # manifest ids are zero-padded (r01c15) — the probe must use the same format,
    # otherwise every tile counts as absent and land tiles get picked
    absent_positions = [(tr_, tc_) for tr_ in range(36) for tc_ in range(72) if f"r{tr_:02d}c{tc_:02d}" not in have]
    stride2 = max(1, len(absent_positions) // 20)
    for k, (tr_, tc_) in enumerate(absent_positions[::stride2][:20]):
        r = tr_ * TILE_CELLS + (k * 313) % TILE_CELLS
        c = tc_ * TILE_CELLS + (k * 733) % TILE_CELLS
        lon, lat = cell_lonlat(r, c)
        coordinates.append({
            "kind": "tile-absent",
            "lon": round(lon, 7),
            "lat": round(lat, 7),
            "cellRow": r,
            "cellCol": c,
            "tileId": f"r{tr_:02d}c{tc_:02d}",
        })
    log(f"20 tile-absent coordinates derived ({len(absent_positions)} all-water tiles available)")

    # ---- 5 sentinel coordinates (existing tile, non-land cell centre) -------
    for i, t in enumerate(picked[:5]):
        mask = tile_land_mask(t["row"], t["col"])
        flat_order = (i * 613) % (TILE_CELLS * TILE_CELLS)
        for k in range(TILE_CELLS * TILE_CELLS):
            idx = (flat_order + k) % (TILE_CELLS * TILE_CELLS)
            if not mask.flat[idx]:
                break
        r = t["row"] * TILE_CELLS + idx // TILE_CELLS
        c = t["col"] * TILE_CELLS + idx % TILE_CELLS
        lon, lat = cell_lonlat(r, c)
        coordinates.append({
            "kind": "sentinel",
            "lon": round(lon, 7),
            "lat": round(lat, 7),
            "cellRow": r,
            "cellCol": c,
            "tileId": t["id"],
        })
    log("5 sentinel coordinates derived")

    # ---- 15 out-of-grid coordinates ------------------------------------------
    out_pairs = [
        (180.0, 0.0), (180.5, 10.0), (200.0, 20.0), (-180.1, 0.0), (-181.0, -10.0),
        (0.0, 90.0), (0.0, 95.0), (10.0, 90.5), (-10.0, 100.0), (0.0, -90.0),
        (0.0, -90.5), (-45.0, -95.0), (179.9999 + 0.0002, 45.0), (200.0, -80.0), (-360.0, 45.0),
    ]
    for lon, lat in out_pairs:
        coordinates.append({"kind": "out-of-grid", "lon": lon, "lat": lat})
    log("15 out-of-grid coordinates derived")
    assert len(coordinates) == 100

    # ---- 10 province aggregates ----------------------------------------------
    by_name = {}
    for f in feats:
        key = (f["props"]["name"], f["props"]["admin"])
        by_name.setdefault(key, f)
    provinces_out = []
    for name, admin in PROVINCE_SELECTION:
        f = by_name.get((name, admin))
        if f is None:
            sys.exit(f"make-sample-reference: province ({name}, {admin}) not found in the committed dataset")
        geom = f["geom"]
        west, south, east, north = f["bbox"]
        r0 = max(0, math.floor((90 - north) * CELLS_PER_DEG))
        r1 = min(GLOBAL_ROWS, math.ceil((90 - south) * CELLS_PER_DEG))
        c0 = max(0, math.floor((west + 180) * CELLS_PER_DEG))
        c1 = min(GLOBAL_COLS, math.ceil((east + 180) * CELLS_PER_DEG))
        rows, cols = r1 - r0, c1 - c0
        tr_ = from_origin(-180.0 + c0 / CELLS_PER_DEG, 90.0 - r0 / CELLS_PER_DEG, 1.0 / CELLS_PER_DEG, 1.0 / CELLS_PER_DEG)
        mask = rasterize([(geom, 1)], out_shape=(rows, cols), transform=tr_, fill=0, all_touched=False, dtype="uint8").astype(bool)
        cells = int(mask.sum())
        if cells == 0:
            sys.exit(f"make-sample-reference: province ({name}, {admin}) covers no cell centres")

        elev = np.rint(eto.read(1, window=rasterio.windows.Window(c0, r0, cols, rows))).astype(np.int64)
        vals = elev[mask]
        # land-cover majority per cell over the CCI 3x3 blocks
        cr0, cc0 = r0 * 3, c0 * 3
        block = np.asarray(lccs[0, cr0:r1 * 3, cc0:c1 * 3], dtype=np.uint8)
        mapped = lut[block]
        if np.any(mapped == 255):
            bad = sorted({int(v) for v in block.ravel()[mapped.ravel() == 255]})
            sys.exit(f"make-sample-reference: unmapped CCI values {bad} inside ({name}, {admin})")
        n = rows * cols
        # per-cell 3x3 blocks: the transpose (0,2,1,3) is what makes each flat
        # group of 9 the (dy,dx) neighbourhood of ONE cell — without it the
        # groups mix neighbouring cells across sub-rows (caught by TC-0438)
        blk = mapped.reshape(rows, 3, cols, 3).transpose(0, 2, 1, 3).reshape(n, 9)
        counts = np.zeros((n, max_class + 1), dtype=np.int8)
        idx = np.arange(n, dtype=np.int32)
        for i in range(9):
            counts[idx, blk[:, i]] += 1
        winner = (np.argmax(counts[:, 1:], axis=1) + 1).astype(np.uint8).reshape(rows, cols)
        classes = winner[mask]
        census = np.bincount(classes, minlength=max_class + 1)
        shares = []
        for c in legend["classes"]:
            cnt = int(census[c["id"]])
            if cnt > 0:
                shares.append({"classId": c["id"], "cells": cnt, "share": round(cnt / cells, 6)})
        shares.sort(key=lambda s: (-s["share"], s["classId"]))
        provinces_out.append({
            "provinceId": f["props"]["neId"],
            "name": name,
            "admin": admin,
            "geometryCells": cells,
            "expectedElevation": {
                "meanM": round(float(vals.mean()), 3),
                "minM": int(vals.min()),
                "maxM": int(vals.max()),
                "cells": cells,
            },
            "expectedLandCoverCells": cells,
            "expectedShares": shares,
        })
        log(f"province {name} ({admin}): {cells} cells, mean {float(vals.mean()):.1f} m, {len(shares)} classes")
    eto.close()
    cci.close()

    doc = {
        "type": "farmandeh/geo-sample-reference@1",
        "note": "independent reference for the WBS-008053 sampling acceptance, generated from the pinned raw sources (rasterio ETOPO windowed reads; the 3x3 exact-block majority recomputed from the CCI NetCDF; per-tile cell-centre land masks via rasterio) — never from the committed tile binaries or the TS sampler; deterministic, no timestamps",
        "grid": {"cellArcsec": 30, "tileRows": 36, "tileCols": 72, "tileCells": 600},
        "coordinates": coordinates,
        "provinces": provinces_out,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    log(f"wrote {OUT} ({len(coordinates)} coordinates, {len(provinces_out)} provinces)")


if __name__ == "__main__":
    main()
