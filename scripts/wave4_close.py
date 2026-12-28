#!/usr/bin/env python3
# wave4_close.py — P05 wave 4 workbook flip: WBS-008047..008050 -> COMPLETED & VERIFIED,
# TC-0420..TC-0423 registrations in 10_TEST_CATALOG, CHG-031 in 12_CHANGELOG.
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
    "WBS-008047": (
        "TC-0420 green in repo suite (5 tests, packages/sim-data/geo/tests/settlements-source.test.ts) "
        "+ data/geo/settlements-source.json: Natural Earth ne_10m_populated_places_simple v5.1.2 pinned as the "
        "settlement-points source (4,932,147 bytes, sha256 fd3fa867a320cbd5; 7,342 named Point features, 100% unique "
        "ne_id, 0 null geometries, 0 WGS84-invalid coordinates). Licence audit row LA-2026-005 in data/geo/source-register.json "
        "rides the archived NE v5.1.2 public-domain dedication of LA-2026-001..003 (same publisher, same release tag, same "
        "licence file); the GeoNames CC-BY attribution candidate and the OSM ODbL share-alike candidate were NOT taken. "
        "Exactly 1 source record with version + licence name + audit result, 0 unaudited fields; build-time sha256 verification "
        "wired into scripts/build-geo-data.mjs (settlements input); population/economic columns are POP-domain and not ingested."
    ),
    "WBS-008048": (
        "TC-0423 green in repo suite (8 tests, packages/sim-data/geo/tests/settlements-dataset.test.ts) + "
        "data/geo/settlements.geojson.br (192,857 B brotli of the 3.0 MB dataset, manifest sha256-pinned) + "
        "data/geo/reports/settlements-validation.json: 7,321 of the 7,342 audited points assigned to exactly one parent "
        "province each by the WBS-008050 spatial index (parentProvinceId = the containing province's neId); 0 rows without "
        "a parent province id; 100% of rows carry source {dataset, version, neId, featureClass} and confidence=documented; "
        "the 21 unassignable offshore/outline points (incl. the 3 Antarctica stations) are excluded with a full per-row "
        "ledger — the at-sea nearest-province fallback is out of scope (WBS-008050 boundary). Hermetic cross-checks: a "
        "FRESHLY built index over the committed provinces re-answers all 7,321 row coordinates with 100% agreement, an "
        "independent even-odd scan agrees on a 500-row seeded sample, and the whole dataset re-passes the WBS-008049 record "
        "model (contiguous monotonic ids 1..7,321, unique nameKeys settlement.ne.<ne_id>). Real-world spot locks: "
        "Tehran->Tehran|Iran, Rome->Roma|Italy; 2,783 distinct parent provinces."
    ),
    "WBS-008049": (
        "TC-0422 green in repo suite (15 tests, packages/sim-data/geo/tests/settlement.test.ts) + src/settlement.ts: the "
        "GEO.043 settlement record model — point-or-footprint geometry with the exactly-one rule (both/neither refused), "
        "mandatory footprint bounding box, the exactly-one-parent gate (0 candidates = no covering province, 2+ = "
        "unrepaired border-crossing before the ASM-GEO-08 tie-break; both GEO-SET-PARENT-COUNT), known-province existence "
        "check, the POP/URB field-ownership guard (population/economy refused with GEO-SET-FIELD-OWNERSHIP) and the batch "
        "monotonic-id invariant (strictly ascending unique settlementIds with seen-set duplicate detection). Acceptance "
        "counts machine-checked with seeded fixtures: 20/20 zero-or-two-parent records rejected, 20/20 valid records "
        "accepted and normalised, 20/20 footprint records without a bbox rejected (0 accepted). Typed GEO-SET-* errors "
        "for id/name/class/geometry/point/footprint-ref/footprint-bbox/parent/flags; byte-identical determinism on re-validation."
    ),
    "WBS-008050": (
        "TC-0421 green in repo suite (21 tests, packages/sim-data/geo/tests/spatial-index.test.ts) + src/spatial-index.ts: "
        "the uniform-grid province index (full WGS84 lon domain x data lat extent, default 1-degree cells) answering "
        "point-in-province (even-odd with per-part bbox prefilter, holes; smallest-id shared-border tie-break per "
        "GEO#picking rule 2) and bbox intersection (closed-set semantics: ring-edge slab tests + box-corner containment), "
        "every output ID-ordered with 0 unordered results. THE ACCEPTANCE: 100,000 seeded random points inside the dataset "
        "extent match an INDEPENDENT brute-force scan (own even-odd formulation, per-part bbox prefilter, ascending "
        "first-hit) in 100% of cases; p95 point-query time 0.057 ms vs the proposed 1 ms budget (monotonic hrtime, 100k "
        "measured queries, p50 0.0005/p99 0.073/max 0.25 ms); 200 seeded bbox queries incl. wrapped antimeridian boxes "
        "match the brute-force scan. Dataset report locks: 4,589 features, 360x174 grid, 62,640 cells / 30,849 populated, "
        "64,142 -> 58,790 entries, 87 max candidates; byte-identical determinism of two builds; antimeridian inventory "
        "locked (0 genuine wraps, 1 pole-spanning band)."
    ),
}

INDEPENDENT = {
    "WBS-008047": (
        "\u2611 P05-RV-4 PASS: the licence-audit-before-load chain is machine-checked end to end — the source record is "
        "pinned to register row LA-2026-005 (same sha256, same licence, same verdict), the raw blob on disk matches the "
        "pinned sha256 and byte count, and the manifest input entry agrees; the 100%-PD/CC0 rule rejects the GeoNames "
        "CC-BY and OSM ODbL candidates on licence terms rather than convenience."
    ),
    "WBS-008048": (
        "\u2611 P05-RV-4 PASS: two independent checkers re-derive the assignment — a freshly built spatial index re-queries "
        "every row (100% agreement) and an independently written even-odd scan agrees on a 500-row seeded sample; the "
        "committed manifest diff caught the pipeline-order wipe of the wave-3 LOD tier pins during the build (56 deleted "
        "lines), fixed in-wave by making the manifest a shared artifact whose foreign entries are preserved; the byte "
        "reproducibility of the dataset was confirmed by a full second build (identical sha256s)."
    ),
    "WBS-008049": (
        "\u2611 P05-RV-4 PASS: the seeded acceptance fixtures acted as the independent checker — the [3,7,3] duplicate "
        "fixture caught the batch duplicate detector matching only immediate repeats (it reported the monotonic break "
        "instead of the duplicate), fixed in-wave with a seen-set; the exactly-one-parent gate, the mandatory footprint "
        "bbox and the POP/URB ownership guard each reject their own seeded 20; normalisation is locked value-by-value."
    ),
    "WBS-008050": (
        "\u2611 P05-RV-4 PASS: the 100k-point property against an independently implemented brute force caught a real "
        "defect in-wave — the naive antimeridian rule (raw span > 180 = wrap) mis-classified the pole-spanning Antarctica "
        "band and produced 9,525 mismatches south of -78 degrees; fixed with the wrapped-span comparison classification "
        "(genuine wrap iff wrapped span < 180, else conservative full-domain cover), after which the property, the 200-box "
        "property and the wrapped-box fixtures all lock at 100% with the pole-band test proving full-range candidacy."
    ),
}

flipped = 0
for row in ws.iter_rows(min_row=2):
    wbs = row[cols["WBS"] - 1].value
    if wbs in EVIDENCE:
        row[cols["Status"] - 1].value = "\u2611 COMPLETED & VERIFIED"
        row[cols["Done"] - 1].value = "\u2611"
        row[cols["Evidence"] - 1].value = EVIDENCE[wbs]
        row[cols["Independent"] - 1].value = INDEPENDENT[wbs]
        flipped += 1
print("flipped:", flipped)
assert flipped == 4, "expected to flip exactly 4 rows"

# ------------------------------------------------------------ test catalog --
tc = wb["10_TEST_CATALOG"]
tc_header = [c.value for c in next(tc.iter_rows(min_row=1, max_row=1))]
last_row = max(r[0].row for r in tc.iter_rows(min_row=2) if r[0].value)

TC_ROWS = [
    [
        "TC-0420", "WBS-008047", "GEO", "P05", "UT,DA",
        "Settlement point source locks: the audited source record, the licence register pin and the raw blob "
        "characterization (WBS-008047)",
        "unit/hermetic: re-locks the source record against data/geo/settlements-source.json, the LA-2026-005 register "
        "row and the sha256-pinned blob on disk",
        "exactly 1 settlement source with version + licence name + audit result; 100% public-domain/CC0 with 0 unaudited "
        "fields; register pin agrees (sha256, licence, verdict); blob sha256+bytes match; 7,342 named Point features, "
        "unique ne_id, 0 null geometries, valid WGS84",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/settlements-source.test.ts",
    ],
    [
        "TC-0421", "WBS-008050", "GEO", "P05", "UT,PT,PB",
        "Province spatial index: point-in-province with smallest-id tie-break, bbox intersection, ID-ordered outputs, "
        "antimeridian classification, determinism and the 100k-point brute-force agreement with the p95 timing report",
        "unit+property+perf-behaviour: 13 synthetic fixtures (containment, holes, multipolygon, tie-break, wrapped "
        "boxes/parts, pole band, degenerate parts, typed refusals) + 8 committed-dataset locks incl. the 100,000-point "
        "seeded property vs an independent brute-force scan, 200 seeded bbox queries and the hrtime p95 report",
        "100% index-vs-brute-force agreement on 100,000 points and 200 boxes (incl. wrapped); p95 0.057 ms <= the "
        "proposed 1 ms budget; every cell list strictly ascending and duplicate-free (0 unordered results); two builds "
        "byte-identical; dataset report locked (360x174 grid, 87 max candidates, 0 genuine wraps / 1 pole band)",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/spatial-index.test.ts",
    ],
    [
        "TC-0422", "WBS-008049", "GEO", "P05", "UT,PT",
        "Settlement record model and validator: the exactly-one-parent gate, the point-or-footprint rule, the mandatory "
        "footprint bbox, the POP/URB ownership guard and the batch monotonic-id invariant",
        "unit: seeded acceptance fixtures (20 zero-parent + 20 two-parent rejections, 20 valid accepts, 20 bbox-less "
        "footprint rejections) + the full shape-refusal matrix + batch duplicate/monotonic detection + byte-identical "
        "determinism",
        "20/20 zero-or-two-parent records rejected (GEO-SET-PARENT-COUNT); 20/20 valid accepted and normalised; 20/20 "
        "footprint records without a bbox rejected (0 accepted); population/economy refused (field ownership); batch ids "
        "strictly ascending unique with typed duplicate/monotonic errors",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/settlement.test.ts",
    ],
    [
        "TC-0423", "WBS-008048", "GEO", "P05", "UT,DA,PT",
        "Committed settlement dataset locks: parent assignment completeness, source/confidence coverage, the spatial-index "
        "cross-check, the independent even-odd sample, the model re-validation and the exclusion ledger",
        "unit/hermetic + dataset audit: re-locks data/geo/settlements.geojson.br (manifest sha256-verified) against the "
        "committed provinces, a freshly built index, an independent even-odd scan (500-row seeded sample), the "
        "WBS-008049 batch validator and reports/settlements-validation.json",
        "0 of 7,321 rows without a parent province id and every parent is a province neId; 100% rows carry source "
        "{dataset, version, neId} + confidence; index re-query agrees 100%; independent scan agrees on the sample; the "
        "whole batch re-passes the record model; 21 exclusions fully documented (incl. the 3 Antarctica stations); "
        "contiguous ids 1..7,321, unique nameKeys",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/settlements-dataset.test.ts",
    ],
]
for i, values in enumerate(TC_ROWS):
    r = last_row + 1 + i
    for j, v in enumerate(values):
        tc.cell(row=r, column=j + 1, value=v)
print("TC rows appended:", len(TC_ROWS), "at rows", last_row + 1, "..", last_row + len(TC_ROWS))

# ---------------------------------------------------------------- changelog --
ch = wb["12_CHANGELOG"]
ch_header = [c.value for c in next(ch.iter_rows(min_row=1, max_row=1))]
last_ch = max(r[0].row for r in ch.iter_rows(min_row=2) if r[0].value)

CHG_031 = [
    "CHG-031",
    "2026-12-29",
    "v1.21",
    "Wave completion",
    "P05 wave 4 — the settlement block (WBS-008047, WBS-008048, WBS-008049, WBS-008050 — 4 tasks): the licence-audited "
    "settlement-points source (Natural Earth ne_10m_populated_places_simple v5.1.2, public domain via LA-2026-005 riding "
    "the archived NE dedication; GeoNames CC-BY and OSM ODbL candidates rejected), the uniform-grid province spatial "
    "index (point-in-province with the smallest-id shared-border tie-break and bbox intersection, every output "
    "ID-ordered; 100,000 seeded points match an independent brute-force scan 100% at p95 0.057 ms against the proposed "
    "1 ms budget; per-part antimeridian classification separating genuine wraps from pole-spanning bands — the "
    "Antarctica band bug was caught by the property itself and fixed in-wave), the GEO.043 settlement record model + "
    "validator (exactly-one point-or-footprint geometry, mandatory footprint bbox, the exactly-one-parent gate, the "
    "POP/URB field-ownership guard, batch monotonic ids), and the committed settlement dataset: 7,321 of 7,342 points "
    "assigned to 2,783 provinces with 0 parentless rows, 100% source+confidence coverage, the 21 unassignable "
    "offshore/outline points excluded with a per-row ledger, and the manifest turned into a shared artifact that "
    "preserves foreign entries (the pipeline-order wipe of the wave-3 tier pins was caught by the manifest diff and "
    "fixed in-wave). TC-0420..TC-0423 registered (44 tests); verify six-stage green; geo coverage 96.08 lines / 88.10 "
    "branches (gate 80/70).",
    "WBS-008047, WBS-008048, WBS-008049, WBS-008050",
    "P05/GEO: the game now has its settlement layer anchored to real geography — every settlement is a validated record "
    "with exactly one parent province resolvable through the same spatial index the picker will use, on a fully "
    "licence-audited public-domain source chain. Next per the plan: the borders/claims dataset (WBS-008027) and the "
    "GEO render pipeline tasks of P05.",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_031):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-031 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
