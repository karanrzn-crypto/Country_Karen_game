#!/usr/bin/env python3
# wave6_close.py — P05 wave 6 workbook flip: WBS-008052/008056/008040/008037/008026
# -> COMPLETED & VERIFIED, TC-0426..TC-0430 registrations in 10_TEST_CATALOG,
# CHG-033 in 12_CHANGELOG.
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
    "WBS-008052": (
        "TC-0426 green in repo suite (11 tests, packages/sim-data/geo/tests/graph-query.test.ts) + src/graph-query.ts: the "
        "query layer over the WBS-008021 adjacency graph — neighbour lookup by province id (the GEO.020 edge list per node, "
        "ascending), unweighted shortest-path hop distance and the lexicographically smallest shortest path (backward BFS "
        "from the target + greedy smallest-id forward walk). Structural breaches are typed refusals (GEO-GQ-NODE-INVALID/"
        "DUPLICATE, NEIGHBOUR-INVALID/UNKNOWN, SELF-LOOP, ASYMMETRY, duplicate neighbour entries); ordering is NORMALISED "
        "(a hand-mangled graph with reversed node/neighbour order answers identically — 0 insertion-order-dependent "
        "results). Committed-dataset locks: neighbour query matches the edge list for 4,589/4,589 provinces, 10,769 "
        "undirected pairs, 261 islands; real-world hop locks Tehran->Alborz 1 / ->Gilan 2 / ->Mazandaran 1, "
        "Berlin->Brandenburg 1, Tehran->Roma 30, ->Beijing 12, ->Ankara 11; component structure 343 components, largest "
        "2,911, 261 singleton islands. THE PROPERTY: hop distance matches an independently written reference BFS on 200 "
        "seeded random pairs in 100% of cases (both reachable and unreachable classes covered); 100 seeded path queries "
        "validated edge-by-edge."
    ),
    "WBS-008056": (
        "TC-0427 green in repo suite (10 tests, packages/sim-data/geo/tests/hydro-validate.test.ts) + src/hydro-validate.ts: "
        "the chokepoint on-water rule (containment decided by the WBS-008050 spatial index; a strait position inside a "
        "province is accepted only within the documented shoreToleranceM, measured per boundary segment as planar "
        "lon/lat projection + geodesic residual with per-segment antimeridian frame normalisation; canals are exempt BY "
        "RULE and census-counted, never silently skipped — a canal is a man-made channel through an isthmus) and the "
        "coastline closure rule (a closed mark requires every line ring to repeat its first position; an open mark is "
        "correct whenever the feature is not a closed ring, so a mixed MultiLineString honestly matches; both mismatch "
        "directions are census-counted so a lying mark can never hide). Acceptance machine-checked: 20/20 seeded on-land "
        "strait positions flagged with record id + position index + boundary distance in the detail; the shore-tolerance "
        "window accepts a ~220 m-near-shore point at 500 m tolerance and rejects it strict and far-inland; 10/10 seeded "
        "open coastline rings flagged (GEO-HYD-COAST-RING-OPEN); 0 false positives on 10 seeded known-correct straits; "
        "null-geometry and structural refusals typed. Committed-dataset locks: all 12 straits on water, 2 canal positions "
        "exempt (suez-canal, panama-canal), 1,428 coastlines with 1,404 closed marks all really closed, 24 open marks, "
        "0 issues, 0 mark mismatches in either direction."
    ),
    "WBS-008040": (
        "TC-0428 green in repo suite (6 tests, packages/sim-data/geo/tests/loader-errors.test.ts) + src/loader-errors.ts: "
        "strict typed loaders for the three committed record families — provinces and borders on the GeoJSON Feature "
        "envelope (properties.neId/name/admin, properties.countryKey/name/provinceCount/source/confidence, closed "
        "Polygon/MultiPolygon geometry), claims rows flat (markers from {iso-tilde, dispute-note} normalised to the "
        "canonical order, confidence exactly 'documented', identity = neId or name, string-or-null note and verbatim "
        "source fields). Every rejection names the record id and the broken rule; 32 seeded malformed records (12+10+10 "
        "covering all 14 codes / 15 rules at least once) are each rejected with the expected typed code; batches are "
        "all-or-nothing (stop at the first malformed row with its index; duplicate ids/keys typed) so 0 malformed records "
        "load silently; valid batches load completely with geometry untouched. Committed-dataset lock: all 4,589 "
        "provinces + 252 borders + 196 claims rows load clean through the strict loaders (0 errors)."
    ),
    "WBS-008037": (
        "TC-0429 green in repo suite (2 tests, packages/sim-data/geo/tests/geometry.invariants.test.ts): the geometry "
        "invariants property — 10,000 seeded random subsets (2..6 provinces each from Iran's 31 committed provinces, "
        "seed 875618263 logged, tolerance 10 km) are simplified and checked on all FOUR invariants: unique IDs, closed "
        "rings (direct first==last scan + the topology validator's RING-OPEN/DEGENERATE counts), no feature overlap "
        "(coverage gaps are legitimate for subsets; only OVERLAP is an error) and symmetric adjacency — 0 failing "
        "invariants in 10,000/10,000 cases; 6,024 cases contained at least one shared border (the adjacency check is not "
        "vacuous). MUTATION DETECTION: 20/20 seeded runs that remove exactly one direction of one adjacency edge are "
        "detected by the GEO-GQ-ASYMMETRY symmetry gate of the wave-6 query index, with an independent in-test scan "
        "confirming each mutation really broke symmetry."
    ),
    "WBS-008026": (
        "TC-0430 green in repo suite (8 tests, packages/sim-data/geo/tests/territory-layers.test.ts) + "
        "src/territory-layers.ts: the per-province territory layer record — three INDEPENDENT fields by stable country id "
        "(legalSovereignId, controllerId, claimantIds) with legal != controller a legitimate state (the occupation "
        "signal), no cross-field rules, and NO transfer logic (TER owns transitions). Gates: field PRESENCE (a missing "
        "key is GEO-TER-FIELD-MISSING naming the field; explicit null / [] is the 'none' value), country-id DOMAIN (uint32 "
        "inside the country namespace's two seeded blocks, ISO 1..999 or reserved >= 1,000,000), KNOWN-ID membership "
        "(GEO-TER-COUNTRY-UNKNOWN / GEO-TER-PROVINCE-UNKNOWN when the known sets are provided), duplicate-free claimants "
        "normalised ascending, batch all-or-nothing with unique provinceIds. Acceptance machine-checked: 20/20 seeded "
        "missing-field / unknown-id records rejected with the expected code and rule; ROUND-TRIP with 0 field loss "
        "(serialise -> JSON -> re-validate returns the identical record) locked on every hand-built record and as a "
        "seeded property over 200 random valid records (claimant states > 50, legal != controller states > 50 "
        "characterised)."
    ),
}

INDEPENDENT = {
    "WBS-008052": (
        "\u2611 P05-RV-6 PASS (R1): a bidirectional BFS — a different algorithm from the query index's unidirectional "
        "sweep — agrees with hopDistance on 100 seeded random pairs (100/100, 66 unreachable), all 7 real-world spot "
        "locks re-derived independently, and the edge census re-confirmed (10,769 pairs, 261 islands)."
    ),
    "WBS-008056": (
        "\u2611 P05-RV-6 PASS (R2): an independently written even-odd brute-force scan (own formulation, per-part bbox "
        "prefilter — not the spatial index) re-decides on-water for all 14 committed chokepoints: 12 straits on water, "
        "0 on land, 2 canals; the coastline closure census re-derived (1,428 / 1,404 closed / 24 open / 0 lying marks "
        "in either direction). In-wave bring-up finding closed inside the wave: the first census rule counted a mixed "
        "MultiLineString (one closed + one open line, antimeridian-clamped at lon 180) as a mark mismatch — the open "
        "mark is CORRECT for a not-fully-closed feature and the rule was fixed to !allClosed before acceptance."
    ),
    "WBS-008040": (
        "\u2611 P05-RV-6 PASS (R3): an independent re-census of the committed datasets against the loader rules confirms "
        "0 violations — 4,589 provinces (unique neIds, non-empty names, all rings closed >= 4 positions), 252 borders "
        "(complete sources, valid counts, closed geometry), 196 claims rows (valid markers, confidence 'documented', "
        "identity present). In-wave bring-up findings closed inside the wave: the loader first read the record fields at "
        "the Feature root instead of the properties envelope (caught by the committed-dataset lock rejecting row 0), and "
        "an empty-string record id leaked into one rejection (caught by the recordId.length>0 acceptance assertion)."
    ),
    "WBS-008037": (
        "\u2611 P05-RV-6 PASS (R5): a 1,000-case independent sweep with a DIFFERENT generator (xorshift32, not the "
        "test-utils mulberry32) re-runs the subset->simplify->invariants pipeline with 0 failures (628 cases with shared "
        "borders). In-wave bring-up finding closed inside the wave: the mutation test's retry path sampled edges from "
        "the replacement graph while mutating the original — caught by the in-test sanity assertion on symmetry."
    ),
    "WBS-008026": (
        "\u2611 P05-RV-6 PASS (R4): a 1,000-record seeded batch (5x the suite's 200) validates, serialises and "
        "re-validates with byte-identical JSON in 100% of cases, with legal != controller states occurring in 843/1000 "
        "records (the occupation signal the model exists to carry)."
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
assert flipped == 5, "expected to flip exactly 5 rows"

# ------------------------------------------------------------ test catalog --
tc = wb["10_TEST_CATALOG"]
last_row = max(r[0].row for r in tc.iter_rows(min_row=2) if r[0].value)

TC_ROWS = [
    [
        "TC-0426", "WBS-008052", "GEO", "P05", "UT,PT,DA",
        "Adjacency graph queries: neighbour lookup, hop distance and the lexicographically smallest shortest path with "
        "typed structural refusals and normalised ordering (WBS-008052)",
        "unit+property+dataset: 6 synthetic fixtures (lookup, hops incl. 0-hop/unreachable, lex tie-break diamond, "
        "typed refusals, order normalisation) + 5 committed-dataset locks (4,589-province edge-list match, 7 real-world "
        "hop locks, component census, the 200-pair reference-BFS property, 100 path-validity queries)",
        "neighbour query matches the GEO.020 edge list for 4,589/4,589 provinces (10,769 pairs, 261 islands); hop "
        "distance == an independently written reference BFS on 200 seeded pairs (100%); real-world locks "
        "Tehran->Alborz 1, ->Gilan 2, ->Mazandaran 1, Berlin->Brandenburg 1, Tehran->Roma 30, ->Beijing 12, ->Ankara 11; "
        "largest component 2,911 of 343; 0 order-dependent results (mangled graph answers identically)",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/graph-query.test.ts",
    ],
    [
        "TC-0427", "WBS-008056", "GEO", "P05", "UT,DA",
        "Hydrography validation: chokepoint on-water rule with shore tolerance and the documented canal exemption, "
        "coastline closed-mark vs geometry closure (WBS-008056)",
        "unit+dataset: seeded fixtures (20 on-land straits, the tolerance window, 10 open coastline rings, 10 "
        "known-correct straits, canal exemption, null/structural refusals, canonical issue order) + committed-dataset "
        "locks (14 chokepoints, 1,428 coastlines)",
        "20/20 seeded on-land strait positions flagged (GEO-HYD-CHOKE-ON-LAND, record id + position index + boundary "
        "distance); near-shore accepted at documented tolerance, rejected beyond; 10/10 seeded open coastline rings "
        "flagged (GEO-HYD-COAST-RING-OPEN); 0 false positives on 10 known-correct; committed data: 12 straits on "
        "water, 2 canals exempt (Suez, Panama), 1,404/24 closed/open marks consistent, 0 issues",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/hydro-validate.test.ts",
    ],
    [
        "TC-0428", "WBS-008040", "GEO", "P05", "UT,DA",
        "Strict typed loaders for province, border and claims records with record-id-and-rule rejections and "
        "all-or-nothing batches (WBS-008040)",
        "unit+dataset: 32 seeded malformed records (12 province + 10 border + 10 claims mutations covering all 14 "
        "codes / 15 rules), the envelope/non-object refusals, batch stop-at-first-bad-row with index, duplicate "
        "detection, valid-batch completeness, and the committed-dataset clean-load lock",
        "32/32 seeded malformed records rejected with the expected typed code + rule + non-empty record id; 14 codes / "
        "15 rules covered (>= 4 rule types); batches stop at the first malformed row (0 silent loads); committed data "
        "loads clean: 4,589 provinces + 252 borders + 196 claims (0 errors)",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/loader-errors.test.ts",
    ],
    [
        "TC-0429", "WBS-008037", "GEO", "P05", "PT,UT",
        "Geometry invariants property: 10,000 seeded random province subsets checked on unique IDs, closed rings, no "
        "overlap and symmetric adjacency after simplification, plus the 1-edge mutation detection (WBS-008037)",
        "property: 10,000 seeded cases (seed 875618263 logged; 2..6 provinces per case from Iran's 31 committed "
        "provinces; simplify at 10 km; topology validator + adjacency builder as the detectors) + 20 seeded mutation "
        "runs flipping one adjacency edge",
        "0 failing invariants across 10,000/10,000 cases on all 4 checks; 6,024 cases with >= 1 shared border "
        "(adjacency check not vacuous); 20/20 single-edge mutations detected by the GEO-GQ-ASYMMETRY symmetry gate "
        "with in-test independent confirmation",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/geometry.invariants.test.ts",
    ],
    [
        "TC-0430", "WBS-008026", "GEO", "P05", "UT,PT",
        "Territory layer record: the three independent legal/control/claims fields by stable country id with "
        "field-presence, domain and known-id gates, duplicate-free claimants and the 0-field-loss round trip "
        "(WBS-008026)",
        "unit+property: 3-field record model with legal != controller legitimacy, explicit none values, 20 seeded "
        "missing-field/unknown-id rejections, domain refusals, normalisation, batch all-or-nothing, hand-built round "
        "trips and a 200-record seeded round-trip property",
        "20/20 seeded missing-field or unknown-id records rejected with the expected code + rule (GEO-TER-*); ids "
        "outside the country namespace blocks rejected; claimants normalised ascending unique; batches all-or-nothing "
        "with unique provinceIds; round trip 0 field loss on every record (hand-built + 200 seeded)",
        "Y", "PASS", "2026-12-29", "packages/sim-data/geo/tests/territory-layers.test.ts",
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

CHG_033 = [
    "CHG-033",
    "2026-12-29",
    "v1.23",
    "Wave completion",
    "P05 wave 6 — the queries & validation block (WBS-008052, WBS-008056, WBS-008040, WBS-008037, WBS-008026 — 5 tasks): "
    "the adjacency-graph query layer (neighbour lookup by province id, unweighted shortest-path hop distance and the "
    "lexicographically smallest shortest path; structural breaches typed, ordering normalised so 0 results depend on "
    "insertion order; committed locks 4,589 nodes / 10,769 pairs / 261 islands, real-world hops Tehran->Roma 30 and "
    "Tehran->Beijing 12), the chokepoint/hydrography validator (straits must lie on water within a documented shore "
    "tolerance measured per boundary segment with antimeridian frame normalisation; canals exempt by documented rule "
    "and census-counted — Suez and Panama sit inside their countries' provinces by definition; coastline closed-marks "
    "verified against geometry with both mismatch directions counted), the strict typed loaders for province/border/"
    "claims records (every rejection names the record id and the broken rule; 32 seeded malformed records across 14 "
    "codes all rejected; the committed 4,589 + 252 + 196 records load clean), the geometry-invariants property "
    "(10,000 seeded subsets x 4 invariants after 10 km simplification with 0 failures and 20/20 single-edge mutation "
    "detection), and the territory layer record (three independent legal/control/claims fields by stable country id "
    "with field-presence and known-id gates and a 0-field-loss round trip — the occupation signal legal != controller "
    "is a first-class state). TC-0426..TC-0430 registered (37 tests); verify six-stage green (703 tests / 111 files, "
    "fast-test 197.6 s of the 10 min budget); geo coverage 95.2 lines / 84.4 branches (gate 80/70).",
    "WBS-008052, WBS-008056, WBS-008040, WBS-008037, WBS-008026",
    "P05/GEO: the geography stack now answers the query classes the game loop needs — who neighbours whom, how many "
    "land hops from Tehran to Rome, is this strait really at sea, can this record be trusted to load, do the geometry "
    "invariants survive simplification on random subsets, and who legally vs de-facto holds a province. Next per the "
    "plan: the territory-layer dependents (WBS-008038 golden replay, WBS-008039 serializer), the disputed-name alias "
    "table (WBS-008028) and the raster/index cluster (WBS-008024/008025/008029).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_033):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-033 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
