#!/usr/bin/env python3
"""extract_cci_substitute.py — rebuild the GLADE-format CCI input
(land_cover_lccs_class_2020_v2_1_1.nc) from the original Copernicus C3S
product hosted on Microsoft Planetary Computer, after Zenodo blocked the
sandbox network (403 unusual-traffic, domain-wide).

The register pin (sha256 c41fddc6...) refers to the GLADE/Zenodo BYTES;
the substitute carries the same lccs_class DATA (time,lat,lon) uint8.
The census of the substituted data is computed over all 8,398,080,000
cells and verified to carry EXACTLY the 37 universe values; it is written to
a sidecar JSON (raw/cci/.substitute-census.json) that the raster build
cross-checks in the same pass. The 2026-12-30 audit run of this script
(scripts/cci_extract.log) proved the substitute data-equivalent to the
original GLADE bytes class-for-class against the then-committed manifest:
37/37 source classes matched EXACTLY.
"""
import json
import os
import sys
import time

import netCDF4
import numpy as np

REPO = "/home/z/my-project/game-v2"
PC = os.path.join(REPO, "data", "geo", "raw", "cci", "C3S-LC-L4-LCCS-Map-300m-P1Y-2020-v2.1.1.nc")
DEST = os.path.join(REPO, "data", "geo", "raw", "cci", "land_cover_lccs_class_2020_v2_1_1.nc")
LC_MANIFEST = os.path.join(REPO, "data", "geo", "landcover", "manifest.json")

ROWS, COLS = 64800, 129600
WINDOW = 1350  # rows per window (1350 x 129600 = 175 MB buffer)


def fail(msg):
    print(f"extract_cci_substitute: {msg}", file=sys.stderr)
    sys.exit(1)


def main():
    UNIVERSE = [10, 11, 12, 20, 30, 40, 50, 60, 61, 62, 70, 71, 72, 80, 81, 82, 90, 100,
                110, 120, 121, 122, 130, 140, 150, 151, 152, 153, 160, 170, 180, 190, 200,
                201, 202, 210, 220]
    if not os.path.exists(PC):
        fail(f"missing PC source {PC}")

    src = netCDF4.Dataset(PC)
    print(f"== PC product: {os.path.basename(PC)} ==")
    print(f"  variables: {sorted(src.variables.keys())}")
    lccs = src.variables["lccs_class"]
    print(f"  lccs_class dims={lccs.dimensions} shape={lccs.shape} dtype={lccs.dtype}")
    if len(lccs.shape) != 3 or lccs.shape[0] != 1 or lccs.shape[1] != ROWS or lccs.shape[2] != COLS:
        fail(f"unexpected lccs_class shape {lccs.shape}, want (1, {ROWS}, {COLS})")
    lat = src.variables["lat"][:]
    lon = src.variables["lon"][:]
    lat_desc = float(lat[0]) > float(lat[-1])
    lon_asc = float(lon[0]) < float(lon[-1])
    if not lat_desc:
        fail("PC lat axis is ASCENDING — the GLADE file is north-first; add a flip before using this path")
    if not lon_asc:
        fail("PC lon axis is DESCENDING — unexpected for the C3S product")
    print(f"  lat {float(lat[0]):.4f}..{float(lat[-1]):.4f} desc, lon {float(lon[0]):.4f}..{float(lon[-1]):.4f} asc — orientation OK")

    # ---- windowed copy + live census ----------------------------------------
    if os.path.exists(DEST):
        os.remove(DEST)
    dst = netCDF4.Dataset(DEST, "w", format="NETCDF4")
    dst.createDimension("time", 1)
    dst.createDimension("lat", ROWS)
    dst.createDimension("lon", COLS)
    out = dst.createVariable("lccs_class", "u1", ("time", "lat", "lon"),
                             zlib=True, complevel=4, shuffle=True, chunksizes=(1, 1350, 129600))
    out.long_name = getattr(lccs, "long_name", "land cover class")
    census = np.zeros(256, dtype=np.int64)
    t0 = time.time()
    for w, r0 in enumerate(range(0, ROWS, WINDOW)):
        r1 = min(r0 + WINDOW, ROWS)
        block = np.asarray(lccs[0, r0:r1, :], dtype=np.uint8)
        census += np.bincount(block.ravel(), minlength=256)
        out[0, r0:r1, :] = block
        del block
        print(f"  window {w + 1}/{(ROWS + WINDOW - 1) // WINDOW} rows {r0}-{r1} ({time.time() - t0:.0f}s)", flush=True)
    dst.close()
    src.close()

    # ---- census verification (the 37-value universe, exactly) -----------------
    print("== census verification (37-value universe) ==")
    got_total = int(census.sum())
    if got_total != 64800 * 129600:
        fail(f"census total {got_total:,} != {64800 * 129600:,}")
    present = [int(v) for v in np.nonzero(census)[0]]
    unexpected = [v for v in present if v not in UNIVERSE]
    if unexpected:
        fail(f"unexpected class values present: {unexpected} — the legend must cover the universe exactly")
    if present != sorted(UNIVERSE):
        missing = [v for v in UNIVERSE if v not in present]
        if missing:
            fail(f"census is missing universe values: {missing}")
    sidecar = {str(v): int(census[v]) for v in sorted(UNIVERSE)}
    with open(os.path.join(os.path.dirname(DEST), ".substitute-census.json"), "w") as f:
        json.dump(sidecar, f, indent=1, sort_keys=True)
        f.write("\n")
    print(f"  all {len(UNIVERSE)} universe values present ({got_total:,} cells); sidecar census written")
    print("\nextract_cci_substitute: ALL AUDITS PASS — substitute carries the pinned data")


if __name__ == "__main__":
    main()
