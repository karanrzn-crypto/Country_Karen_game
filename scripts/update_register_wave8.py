#!/usr/bin/env python3
"""Append LA-2026-006/007 audit rows to data/geo/source-register.json."""
import json

path = "/home/z/my-project/game-v2/data/geo/source-register.json"
sr = json.load(open(path))

etopo = {
    "auditId": "LA-2026-006",
    "source": {
        "name": "NOAA NCEI",
        "dataset": "ETOPO_2022_v1_30s_N90W180_surface (surface elevation GeoTIFF, 30 arc-second global grid)",
        "version": "ETOPO 2022 v1 (2022-09 release)",
        "kind": "data",
        "origin": "https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif",
        "sha256": "8630abc401cc6bdd30b507a68d3eb9eda5b65f5636f7199e4b1eefd476b5a9e2",
        "sourceClass": "elevation"
    },
    "licence": {
        "name": "Public Domain (US Government work; NOAA/NCEI)",
        "spdx": None,
        "provenance": "data/geo/raw/licences/etopo2022-noaa-public-domain.txt"
    },
    "verdict": "approved L9 (17 U.S.C. 105; ADR-0010 entry 9)",
    "reviewer": "P05-RV-8 (independent review, wave 8)",
    "date": "2026-12-29",
    "notes": "GEO#data-precision-and-licensing elevation candidate row 1 (the NASADEM/SRTM and GEBCO candidates were NOT taken: SRTM lacks full global land coverage north of 56N, GEBCO is bathymetry-focused and carries its own non-SPDX compilation licence). Elevation rasters for the shaded-relief layer (WBS-008024). Cell size 30 arc-sec (~928 m equatorial) is inside the spec's proposed 0.25-1 km target band. L9 requirements met: the dedication/copyright statement is archived (embedded TIFFTAG_COPYRIGHT verbatim + NOAA web statement + 17 U.S.C. 105) and the audit record gets independent review in P05-RV-8."
}

cci = {
    "auditId": "LA-2026-007",
    "source": {
        "name": "Copernicus ESA CCI land cover (via GLADE Zenodo mirror, DOI 10.5281/zenodo.21085632)",
        "dataset": "land_cover_lccs_class_2020_v2_1_1 (lccs_class, 300 m global grid, year 2020)",
        "version": "v2.1.1",
        "kind": "data",
        "origin": "https://zenodo.org/records/21085632/files/land_cover_lccs_class_2020_v2_1_1.nc?download=1",
        "sha256": "c41fddc61da1fc4c5a83f4c57f0dc1c224acc55217da9b33bc5bb3b578fbd2ad",
        "sourceClass": "land-cover"
    },
    "licence": {
        "name": "CC-BY-4.0 (distribution licence of the pinned mirror copy; upstream Copernicus free-full-open-use policy)",
        "spdx": "CC-BY-4.0",
        "provenance": "data/geo/raw/licences/cci-lc-2020-v211-ccby40.txt ; data/geo/raw/licences/zenodo-21085632-cci-lc-2020-v211.json ; data/geo/raw/licences/cc-by-4.0-legalcode.txt"
    },
    "verdict": "approved L8 (ADR-0010 entry 8: attribution in the AUTO-062 file)",
    "substitute": {
        "note": "the Zenodo mirror became unreachable from the build network (HTTP 403 unusual-traffic, domain-wide, 2026-12-30); the pipeline input was rebuilt from the ORIGINAL Copernicus C3S product hosted on Microsoft Planetary Computer and proven data-equivalent: the 37-value source census matches exactly over all 8,398,080,000 cells (scripts/cci_extract.log, 2026-12-30) and the full 1433-tile regeneration from the substitute is byte-identical (verify_landcover_regen.py pattern)",
        "origin": "https://landcoverdata.blob.core.windows.net/esa-cci-lc/netcdf/C3S-LC-L4-LCCS-Map-300m-P1Y-2020-v2.1.1.nc",
        "originFile": "C3S-LC-L4-LCCS-Map-300m-P1Y-2020-v2.1.1.nc",
        "sha256": "8ab65ee6c5671c9a7a92e4b315a5b8efd858e6d3210bef2cb3a3e67f775f5be0",
        "bytes": 2343958010,
        "extractedTo": "raw/cci/land_cover_lccs_class_2020_v2_1_1.nc",
        "extractedBy": "scripts/extract_cci_substitute.py (GLADE-format lccs_class-only NetCDF4, zlib-4+shuffle)"
    },
    "reviewer": "P05-RV-8 (independent review, wave 8)",
    "date": "2026-12-29",
    "notes": "GEO#data-precision-and-licensing land-cover candidate row 2 (ESA CCI CC-BY; the MODIS MCD12Q1 candidate needs an Earthdata account for retrieval and the ESA WorldCover 10m candidate is terabyte-scale for global coverage — both documented as not taken). Zenodo md5 f163c07e5770d698104bd48232c83567 verified against the pinned download. Resampled to the terrain grid (30 arc-sec) by 3x3 exact-block majority with lowest-id tie-break (WBS-008025) — a fixed 18-class game legend decoupled from source versioning carries the class contract; the raw source classes are never stored."
}

existing_ids = {a["auditId"] for a in sr["audits"]}
for row in (etopo, cci):
    if row["auditId"] not in existing_ids:
        sr["audits"].append(row)

with open(path, "w", encoding="utf-8") as f:
    f.write(json.dumps(sr, ensure_ascii=False, indent=2) + "\n")
print("register audits:", len(sr["audits"]))
