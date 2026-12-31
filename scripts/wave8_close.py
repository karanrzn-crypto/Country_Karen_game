#!/usr/bin/env python3
# wave8_close.py — P05 wave 8 workbook flip: WBS-008024/008025/008028
# -> COMPLETED & VERIFIED, TC-0436/TC-0437 registrations in 10_TEST_CATALOG,
# CHG-035 in 12_CHANGELOG.
from openpyxl import load_workbook

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
wb = load_workbook(PATH, data_only=False)

# ---------------------------------------------------------------- helpers --
def header_cols(ws):
    for row in ws.iter_rows(min_row=1, max_row=6):
        if any(isinstance(c.value, str) and str(c.value).startswith("WBS ID") for c in row):
            return {str(c.value).split()[0]: c.column for c in row if c.value}
    raise RuntimeError("header not found in " + ws.title)

ws = wb["02_WBS_MASTER"]
cols = header_cols(ws)

EVIDENCE = {
    "WBS-008024": (
        "TC-0436 green in repo suite (22 tests, packages/sim-data/geo/tests/raster-records.test.ts) + the deterministic "
        "pipeline scripts/build-geo-rasters.mjs (+ .py stage) + src/raster-records.ts: elevation raster TILES for the "
        "shaded-relief layer from the audited public-domain source ETOPO 2022 v1 30 arc-second surface grid (NOAA NCEI, "
        "audit LA-2026-006, L9 — TIFFTAG_COPYRIGHT archived verbatim + the NOAA public-domain statement + 17 U.S.C. "
        "105), clipped to the province extent and stored as tiles. MANIFEST (data/geo/manifest.json outputs + "
        "terrain/manifest.json): tile count, per-tile metre resolution (x by cos(mid-lat), y 927 m), per-tile source "
        "(auditId LA-2026-006 + dataset on EVERY tile — 0 tiles without a source), per-tile sha256/bytes/cells/"
        "landCells, grid block, codec block and value encoding — the acceptance's 'manifest lists tile count, "
        "resolution in m and source per tile'. SIZE: 1,433 land tiles of 600x600 int16 metres (deflate-6 behind the "
        "versioned 20-byte GEL1 header; land mask = cell center inside any committed province polygon via rasterize "
        "all_touched=false; cells outside the extent carry the -32768 sentinel, no bathymetry) — 283.25 MB stored / "
        "1,031.76 MB raw, BOTH under the 1,500 MB budget (proposed); the elevation tile FILES stay untracked by the "
        "FND-P5 large-data policy (like the raw inputs: pinned+rebuildable) with terrain/manifest.json as the "
        "per-tile byte ledger — 0 tiles without a source. ROUND-TRIP: 8/8 build spot cells (Everest, Damavand, Dead "
        "Sea, Mont Blanc, Kilimanjaro, Aconcagua, Tehran, Uluru) match numpy-rint(source float32); 12/12 FRESH review "
        "coordinates match an independent pure-python round-half-even; 0 ETOPO -99999 nodata cells inside the extent; "
        "global min/max -2,908/+8,354 m over the land-mask cells consistent with the ETOPO range (the max is the Everest summit cell 86.93E 27.99N; the -2,908 floor is ETOPO bathymetry under a tiny oceanic islet whose NE admin-1 polygon covers the cell center — the province-extent floor, not a land-surface floor); 308,472,144 land cells (149M km2 land + 14M "
        "Antarctica + inland waters over the ~0.55 km2 mean 30\" cell). Shading parameters remain ART.013 recipe work "
        "(not decided here)."
    ),
    "WBS-008025": (
        "TC-0436 green in repo suite (same 20-test file) + the raster pipeline + src/raster-records.ts: land-cover "
        "raster from the audited source Copernicus ESA CCI lccs_class v2.1.1 year 2020 300 m (audit LA-2026-007, L8 "
        "CC-BY-4.0 — Zenodo mirror DOI 10.5281/zenodo.21085632 pinned; the mirror is 403-blocked from the build network so the input was rebuilt from the ORIGINAL Copernicus C3S product on Microsoft Planetary Computer and proven data-equivalent — the 37-value source census matches exactly over all 8,398,080,000 cells and the review R1b/R5 re-proved it independently; canonical legal code + attribution string archived; the MODIS candidate needs an Earthdata account and WorldCover is terabyte-scale — both "
        "documented as not taken). FIXED CLASS LEGEND (data/geo/landcover/legend.json, generated from the frozen TS "
        "constant LANDCOVER_LEGEND — single source of truth; the Python stage READS it, never redefines it): 18 game "
        "classes (>= the 8-class floor), unique ids 1..18, each with a unique colour TOKEN reference from the eight "
        "ART tint families (art.tint.landcover.*), names En+Fa, and the documented source-class mapping — disjoint and "
        "covering the 37-value CCI universe EXACTLY (10..220; any source value outside the universe aborts the build "
        "upstream of any pixel). Legend version 1 frozen append-only; the raw source codes are NEVER stored (the "
        "legend-stability risk is answered by never persisting source codes). RESAMPLING: 3x3 EXACT-BLOCK majority "
        "onto the terrain grid (map to game classes FIRST, then count; ties break to the lowest id; the 129600/3 and "
        "8100/3 divisions are exact so blocks never straddle source chunks) — 1,433 uint8 tiles, 37.47 MB stored / "
        "515.88 MB raw, committed in git. 0 UNLISTED PIXELS: the full 8,398,080,000-cell source census carries exactly "
        "the 37 universe values; the stored class census lists only legend ids + the 0 sentinel; the TS loader "
        "rejects an unlisted value pixel-by-pixel at load time (GEO-RAS-CLASS-UNLISTED with pixel row/col). ROUND-"
        "TRIP: 6/6 build spot cells (Amazon->forest, Sahara->bare, Greenland->snow-ice, Caspian->OUTSIDE the extent "
        "— an international sea excluded from the NE admin-1 land polygons, unlike intra-province lakes, verified "
        "against an independent even-odd point-in-polygon scan; Tehran basin, Ganges cropland) match an independent "
        "dict-counter majority; 20/20 seeded review blocks match. Gameplay effects of land cover belong to the owning "
        "domains (boundary respected)."
    ),
    "WBS-008028": (
        "TC-0437 green in repo suite (7 tests, packages/sim-data/geo/tests/names.test.ts) + src/names.ts + the "
        "build-geo-data.mjs section: the disputed-name alias table data/geo/names-disputed.json "
        "(farmandeh/geo-names-disputed@1) — ROW PER DISPUTED FEATURE: the 9 dispute-note features of the pinned "
        "Natural Earth admin-1 blob (the complete census: 8 Nagorno-Karabakh rows + HaZafon/Golan; the 188 iso-tilde "
        "features deliberately NOT rows — '~' is NE's unassigned-ISO marker per the wave-5 claims table, not a "
        "dispute statement). Each row: EXACTLY 1 standard name (the map source's own 'name'), >= 1 sourced alias from "
        "the fixed NE field set [name_alt, name_en, gn_name, gns_name, woe_name, name_fa] — each alias carrying its "
        "evidence field, never hand-typed (D4); e.g. Stepanakert: Khojali (name_alt), Xocali Rayonu (gn_name), "
        "Xankandi (woe_name), the verbatim Persian name_fa استپاناکرت — the verbatim source value, zero editorial "
        "intervention on contested names. FLAGS + NOTE: disputed=true and hatch=true (the AUTO-045 display hint; the "
        "pattern itself is ART's WBS-009039) and the verbatim note on every row — 0 disputed rows without a note. "
        "POLICY STATUS RECORDED: the policy block states the interim AUTO-045 rule and records OQ-004 as OPEN with "
        "decidedHere=false — the final naming policy is NOT decided here (the acceptance's 'open status of the policy "
        "question is recorded'); the validator fails any table that decides it. CROSS-FILE LOCK: every neId is a "
        "dispute-note row of the committed claims.json. The derivation refuses a dispute-note feature with no "
        "standard name (GEO-NAMES-NO-STANDARD-NAME) instead of silently dropping it. Independent recount from the "
        "raw blob: 9/9 rows equal, alias sets verbatim, OQ-004 open."
    ),
}

INDEPENDENT = {
    "WBS-008024": (
        "☑ P05-RV-8 PASS (R1+R4+R6): sha256 of the pinned ETOPO blob re-verified with coreutils sha256sum(1) (a "
        "different tool than the build's hashlib); 12 FRESH sample coordinates (different from the build's spot list) "
        "match an independent pure-python round-half-even of the source float32 read via rasterio — including Ben "
        "Nevis, Mauna Kea, Vinson, Elbrus and three Iranian ridges; the manifest re-verified with ls(1) tile counts, "
        "a pure-python byte re-add, the budget re-computation and 3 fresh per-tile sha256sum(1) checks."
    ),
    "WBS-008025": (
        "☑ P05-RV-8 PASS (R3+R5): an independent walk of legend.json (18 ids 1..18, disjoint source classes covering "
        "the 37-value universe exactly, all 8 ART token families); 20 seeded-random blocks re-counted with a "
        "pure-python dict counter (not numpy) match the stored tiles, and every stored 0-sentinel cell was verified "
        "with a hand-rolled even-odd point-in-polygon over the committed provinces (0 land cells dropped; a mid-"
        "Pacific point sits outside the extent)."
    ),
    "WBS-008028": (
        "☑ P05-RV-8 PASS (R7+R8): an independent recount from the RAW NE blob with the json module (not the TS "
        "derivation) — exactly 9 dispute-note features, every row's standard name/note/flags and the full alias SET "
        "equal to the committed table (including the Persian name_fa values); OQ-004 recorded open with "
        "decidedHere=false; the committed JSON byte-identical to git HEAD across a re-lock re-run."
    ),
}

# ---------------------------------------------------------------- flip rows --
flipped = 0
for row in ws.iter_rows(min_row=2, max_row=ws.max_row):
    wbs = row[0].value
    if wbs in EVIDENCE:
        current = row[cols["Status"] - 1].value
        assert current and "NOT STARTED" in str(current), f"{wbs} unexpected status: {current}"
        row[cols["Status"] - 1].value = "☑ COMPLETED & VERIFIED"
        row[cols["Done"] - 1].value = "\u2611"
        row[cols["Evidence"] - 1].value = EVIDENCE[wbs]
        row[cols["Independent"] - 1].value = INDEPENDENT[wbs]
        flipped += 1
print("flipped:", flipped)
assert flipped == 3, "expected to flip exactly 3 rows"

# ------------------------------------------------------------ test catalog --
tc = wb["10_TEST_CATALOG"]
last_row = max(r[0].row for r in tc.iter_rows(min_row=2) if r[0].value)

TC_ROWS = [
    [
        "TC-0436", "WBS-008024, WBS-008025", "GEO", "P05", "UT,DA",
        "The terrain/land-cover raster record contract: the versioned 20-byte tile container (GEL1/GCL1 + zlib-6 "
        "body), the frozen 18-class land-cover legend, the raster manifests and the committed artifacts "
        "(WBS-008024/WBS-008025)",
        "unit+dataset: synthetic tile round-trips and every typed rejection (bad magic, truncated header, corrupt "
        "body, zero dims, out-of-grid, wrong cell size, wrong sentinel, unlisted class with pixel row/col); the "
        "frozen-legend invariants and the legend validator's seeded mutations (duplicate id, below-minimum count, "
        "unknown token, out-of-universe source value, coverage hole, no-data/version mismatch); the manifest "
        "validator's seeded mutations; dataset locks over the committed legend/manifests/tiles (ledger tiles "
        "inflate, sha256 match, land cells re-count; the untracked elevation tiles byte-locked where materialised)",
        "tiles round-trip byte-exact; all 8 rejection codes fire with the tile id and pixel coordinates in the "
        "detail; the legend covers the 37-value CCI universe disjointly with ids 1..18 and ART tokens; the manifests "
        "pass (1,433 tiles each, every tile sourced + resolved, totals re-add, budget holds, census keys all "
        "listed); committed land-cover tile files match their manifest sha256 and re-count their land cells",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/raster-records.test.ts",
    ],
    [
        "TC-0437", "WBS-008028", "GEO", "P05", "UT,DA",
        "The disputed-name alias table: derivation over the dispute-note marker class, sourced aliases, the "
        "AUTO-045/OQ-004 policy record and the committed names-disputed.json locks (WBS-008028)",
        "unit+dataset: synthetic fixtures (marker-class boundary — tilde and benign notes are NOT rows; sourced "
        "deduped aliases in the fixed slot order; canonical neId ordering; the no-standard-name typed refusal; the "
        "policy block; the validator's seeded mutations incl. a table that decides the open policy) + dataset locks "
        "(9 rows = the complete dispute-note census, every acceptance field present, the cross-file claims lock, the "
        "Stepanakert/Golan spot rows with the verbatim source aliases)",
        "exactly the dispute-note features become rows (9/9); every row: 1 standard name, >= 1 sourced alias, a "
        "note, disputed+hatch flags, a complete source record — 0 rows without a note; the validator fails every "
        "seeded mutation; the committed table passes with OQ-004 recorded open (decidedHere=false)",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/names.test.ts",
    ],
]
for i, values in enumerate(TC_ROWS):
    r = last_row + 1 + i
    for j, v in enumerate(values):
        tc.cell(row=r, column=j + 1, value=v)
print("TC rows appended:", len(TC_ROWS), "at rows", last_row + 1, "..", last_row + len(TC_ROWS))

# ---------------------------------------------------------------- changelog --
ch = wb["12_CHANGELOG"]
last_ch = max(r[0].row for r in ch.iter_rows(min_row=2) if r[0].value)

CHG_035 = [
    "CHG-035",
    "2026-12-29",
    "v1.25",
    "Wave completion",
    "P05 wave 8 — the raster + disputed-names block (WBS-008024, WBS-008025, WBS-008028 — 3 tasks): the elevation "
    "raster pipeline for the shaded-relief input (audited ETOPO 2022 30s public-domain source LA-2026-006; 1,433 "
    "land-clipped int16-metre tiles of 600x600 at 30 arc-sec, deflate-6 behind the versioned GEL1 header, 283.25 MB "
    "stored / 1,031.76 MB raw under the 1,500 MB budget; per-tile manifest ledger with source+resolution+sha256 on "
    "every tile; the tile files untracked per the FND-P5 large-data policy with the manifest as the byte anchor; "
    "8/8 build + 12/12 review spot cells matching the independent rounding), the land-cover raster with the FROZEN "
    "18-class game legend (audited Copernicus ESA CCI 2020 300 m source LA-2026-007 CC-BY-4.0 with the attribution "
    "string recorded for AUTO-062 — the Zenodo mirror 403-blocked, the input rebuilt from the PC-hosted original "
    "Copernicus product with the 37-class census equivalence proven; 3x3 exact-block majority resampling onto "
    "the terrain grid with lowest-id tie-break; legend generated from the TS constant as the single source of "
    "truth, covering the 37-value source universe exactly; 37.47 MB committed tiles with 0 unlisted pixels — enforced at build census AND at TS load "
    "time; 6/6 build + 20/20 review blocks matching independent majorities) and the disputed-name alias table "
    "(the complete 9-feature dispute-note census with sourced standard names + aliases + hatch flags + verbatim "
    "notes, AUTO-045 interim policy with OQ-004 recorded open and decidedHere=false). Plus: two licence-audit "
    "records with archived statements (LA-2026-006 L9 / LA-2026-007 L8 — the register's first L8 row), the "
    "TC-0412 register lock updated to the full ADR-0010 data allowlist, the raster TS contract module "
    "(raster-records.ts) and names.ts in the leaf geo package, and the deterministic build/relock pipeline scripts. "
    "TC-0436/TC-0437 registered (29 tests: 22 + 7); the geo suite green (261 tests / 29 files) with the verify stages re-run at wave close. Working-tree-loss postmortem folded in: the untracked raster artefacts are now gitignore-protected and the pipeline is resume-capable at band and tile granularity.",
    "WBS-008024, WBS-008025, WBS-008028",
    "P05/GEO: the GEO data stack now has its terrain and land-cover rasters with a frozen class legend and licence-"
    "clean sources, plus the disputed-names data for the AUTO-045 display rule. Next per the plan: the elevation/"
    "land-cover sampling query (WBS-008053), the district/land-use decision record (WBS-008054), the 5 km candidate "
    "grid (WBS-008029), then the render block (WBS-008057 MapLibre adapter, WBS-008058 base map).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_035):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-035 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
