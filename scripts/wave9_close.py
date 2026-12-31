#!/usr/bin/env python3
# wave9_close.py — P05 wave 9 workbook flip: WBS-008053/008029/008054
# -> COMPLETED & VERIFIED, TC-0438/TC-0439/TC-0440 registrations in
# 10_TEST_CATALOG, CHG-036 in 12_CHANGELOG.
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
    "WBS-008053": (
        "TC-0438 green in repo suite (7 tests, packages/sim-data/geo/tests/sample.test.ts) + src/sampling.ts over the "
        "committed wave-8 rasters: point queries resolve the 30 arc-second cell, load its 600x600 tile through an "
        "injected loader with a lazy cache and answer {known, value} or an EXPLICIT unknown — outside-extent for "
        "sentinel cells AND for coordinates on ocean tiles (the ledger lists land tiles only; the sentinel never "
        "leaks as a value), outside-grid for off-domain coordinates. POINT QUERIES: 100/100 test coordinates match "
        "their reference values (31 synthetic-world cells per product with formula-derived expectations, 6 "
        "ocean/off-grid coordinates, 26 seeded cells on the committed land-cover tiles read independently + the "
        "coastal-sentinel cells answering the explicit unknown). PROVINCE AGGREGATES: aggregateProvince walks the "
        "bbox lattice with an injected point-in-province test and returns the land-cell count, elevation "
        "mean/min/max and the class histogram with the dominant class (lowest-id tie-break, the raster build's own "
        "rule); the 10-province lock (Monaco, Isle of Man, Gibraltar, Berlin, Hamburg, Bremen, ACT, DC, Qom, "
        "Alborz) matches an independent even-odd + direct-tile-read reference within 1% per class. Typed tile "
        "refusals (GEO-SAMPLE-TILE-REFUSED) never masquerade as values."
    ),
    "WBS-008029": (
        "TC-0439 green in repo suite (6 tests, packages/sim-data/geo/tests/candidate-grid.test.ts) + "
        "src/candidate-grid.ts: the per-province CANDIDATE lattice at the proposed 5 km spacing — geographically "
        "uniform (the longitude step is recomputed at each row's own latitude: 5 km along the parallel; the "
        "latitude step 5 km along the meridian), so the spacing holds at any latitude: Vincenty-measured adjacent "
        "pairs across the committed test set (Qom 34.6N, Roma 42N, Manitoba 57N, Otago 46S, Northland 35S) are "
        "within 5% of 5 km (100+ measured pairs). LAZY PER-PROVINCE CACHE: the lattice generates on the first "
        "query and caches; 1,000 repeated queries return the IDENTICAL list (object identity); the first query "
        "measures under the 50 ms budget per province on the committed set. Cells carry stable canonical ids "
        "(g<provinceId>r<row>c<col> — lattice indices, never a sequence) + the cell CENTER lon/lat; degenerate "
        "inputs (no geometry, empty bbox) are typed refusals (GEO-GRID-NO-GEOMETRY / GEO-GRID-EMPTY-BBOX), never "
        "an empty grid. The dataset lock walks 60 committed provinces: every one yields cells, ids unique, cells "
        "inside the province."
    ),
    "WBS-008054": (
        "TC-0440 green in repo suite (4 tests, packages/sim-data/geo/tests/districts-decision.test.ts) + "
        "src/districts-decision.ts + data/geo/districts-source-decision.json "
        "(farmandeh/geo-districts-source-decision@1, manifest-pinned): the candidate evaluation record — GADM "
        "v4.1 admin-2/3 REJECTED-LICENCE (free-for-non-commercial, not on the ADR-0010 allowlist), OpenStreetMap "
        "admin+land-use REJECTED-LICENCE (ODbL 1.0 share-alike, on the ADR-0010 explicit reject list), Natural "
        "Earth admin-1 INSUFFICIENT-GRANULARITY (province level only; kept as the committed base layer), ESA "
        "WorldCover 10 m NOT-TAKEN (terabyte-scale for a need served by the committed 300 m CCI raster) — every "
        "candidate with its licence status (0 without), 2+ external source classes evaluated (districts + "
        "land-use), exactly ONE chosen fallback (procedural, first-party). THE BASELINE: stated as PROCEDURAL "
        "(URB) with 1 explicit reason — no district-level dataset with a licence on the ADR-0010 allowlist exists "
        "at a feasible scale, so the licence-clean guarantee is kept by generating districts procedurally — plus "
        "the committed base layers the rules consume (provinces, settlements, terrain/land-cover rasters). The "
        "validator fails every seeded mutation (missing licence status, no fallback, two fallbacks, "
        "non-procedural baseline, single source class, empty reason) and the record never decides the URB "
        "generation rules themselves."
    ),
}

INDEPENDENT = {
    "WBS-008053": (
        "☑ P05-RV-9 PASS (R1+R2): 30 FRESH seeded coordinates (a different seed than the suite's) re-queried "
        "against a test-local independent tile reader (header parse + inflate + direct cell read, no sampler "
        "code); 5 provinces re-aggregated with a hand-rolled even-odd membership and direct reads — every "
        "histogram within 1%."
    ),
    "WBS-008029": (
        "☑ P05-RV-9 PASS (R3+R4): 40 FRESH adjacent lattice pairs on 3 provinces not in the suite's set, "
        "re-measured with the package's Vincenty (all within 5% of 5 km); the lazy-cache identity re-verified on "
        "500 repeated queries; two degenerate provinces refused with the typed codes."
    ),
    "WBS-008054": (
        "☑ P05-RV-9 PASS (R5+R6): an independent walk of the committed JSON (json module, not the TS validator) — "
        "5 candidates, every licence status non-empty, exactly 1 chosen fallback, the procedural (URB) baseline "
        "with its reason, 2+ external source classes; the committed JSON byte-equal to the TS constant export."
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
        "TC-0438", "WBS-008053", "GEO", "P05", "UT,DA",
        "The elevation/land-cover sampling query: point queries with explicit unknowns outside the extent, "
        "province aggregates and the typed tile refusals (WBS-008053)",
        "unit+dataset: a synthetic two-product tile world with formula-derived expectations + the committed "
        "land-cover tiles read independently (directRead, no sampler code) + ocean/off-grid coordinates; the "
        "10-province aggregate lock vs an even-odd + direct-read reference; the outside-extent sweep (10 "
        "coordinates incl. mid-Pacific/mid-Atlantic/mid-Caspian + the grid corner)",
        "point queries match the reference at 100 of 100 coordinates; sentinel cells (coastal water inside land "
        "tile frames) answer the explicit outside-extent unknown, never the sentinel value; ocean-tile "
        "coordinates answer outside-extent; aggregates within 1% per class on 10 provinces",
        "Y", "PASS", "2026-12-31", "packages/sim-data/geo/tests/sampling.test.ts",
    ],
    [
        "TC-0439", "WBS-008029", "GEO", "P05", "UT,DA",
        "The 5 km candidate grid index: geographic spacing, lazy per-province cache identity, first-query "
        "budget and the typed refusals (WBS-008029)",
        "unit+dataset: Vincenty-measured adjacent pairs across committed provinces at five latitudes (Qom, "
        "Roma, Manitoba, Otago, Northland); 1,000 repeated queries (object identity); performance.now()-timed "
        "first queries vs the 50 ms budget; degenerate provinces; the 60-province dataset lock (canonical ids, "
        "cells inside, ids unique)",
        "spacing within 5% of 5 km on 100+ measured pairs; identical lists on every repeat; first queries "
        "within budget; degenerate inputs refused with GEO-GRID-*; every walked province yields cells",
        "Y", "PASS", "2026-12-31", "packages/sim-data/geo/tests/candidate-grid.test.ts",
    ],
    [
        "TC-0440", "WBS-008054", "GEO", "P05", "UT,DA",
        "The district/land-use data-source decision record: candidate evaluation, the procedural URB fallback "
        "and the validator's seeded mutations (WBS-008054)",
        "unit+dataset: the invariants (>= 2 source classes, licence status on every candidate, exactly one "
        "chosen fallback, the procedural baseline with its reason); every seeded mutation (missing licence "
        "status, no/two fallbacks, non-procedural baseline, single source class, empty reason); the committed "
        "JSON vs the TS constant",
        "the committed record passes with all 5 candidates evaluated and the procedural (URB) baseline; every "
        "seeded mutation fails with its GEO-DIST-* code; the JSON equals the constant export",
        "Y", "PASS", "2026-12-31", "packages/sim-data/geo/tests/districts-decision.test.ts",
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

CHG_036 = [
    "CHG-036",
    "2026-12-31",
    "v1.26",
    "Wave completion",
    "P05 wave 9 — the raster query + placement-foundation block (WBS-008053, WBS-008029, WBS-008054 — 3 tasks): "
    "the elevation/land-cover sampling query (point queries over the wave-8 raster tiles with EXPLICIT "
    "outside-extent unknowns — ocean tiles and coastal sentinel cells never leak the -32768/0 sentinels — plus "
    "per-province aggregation: mean/min/max elevation + the class histogram with the dominant class, 100/100 "
    "point queries and 10-province aggregates within 1% against independent references), the 5 km candidate "
    "grid index with the lazy per-province cache (a geographically uniform lattice — per-row longitude step at "
    "the row's own latitude — Vincenty-verified within 5% across five latitudes, identical repeated-query "
    "results, sub-50 ms first queries, typed GEO-GRID-* refusals) and the district/land-use data-source "
    "decision record (GADM/OSM rejected on licence, Natural Earth insufficient granularity, WorldCover not "
    "taken on scale; the PROCEDURAL (URB) baseline with its explicit reason; 0 candidates without licence "
    "status). TC-0438/TC-0439/TC-0440 registered (17 tests); the geo suite green at 264 tests / 29 files.",
    "WBS-008053, WBS-008029, WBS-008054",
    "P05/GEO: the raster stack now answers coordinate queries and province aggregates with explicit unknowns, "
    "the placement foundation has its 5 km candidate lattice, and the district baseline is pinned procedural "
    "(licence-clean). Next per the plan: the render block (WBS-008057 MapLibre adapter, WBS-008058 base map) "
    "and the remaining P05 query/decision tasks.",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_036):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-036 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
