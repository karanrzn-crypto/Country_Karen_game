#!/usr/bin/env python3
# wave11_close.py — P05 wave 11 workbook flip: WBS-008034 -> COMPLETED &
# VERIFIED, TC-0445/TC-0446 registrations in 10_TEST_CATALOG, the TC-0442
# count refresh (30 -> 34 post-close isolation cases) and CHG-038 in
# 12_CHANGELOG (v1.28).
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
    "WBS-008034": (
        "TC-0445 green in repo suite (7 tests, packages/sim-data/geo/tests/map-config.test.ts) + "
        "TC-0446 green in repo suite (6 tests, packages/render-map/tests/map-config-wiring.test.ts) + "
        "packages/sim-data/geo/src/map-config.ts + data/geo/map-config.json: the single configuration "
        "file holding EVERY map tuning parameter — the continuous-zoom domain (0..22) and the four "
        "zoom-class thresholds (5/8/11), the Douglas-Peucker tolerance per LOD tier (10/5/2/0.5 km), "
        "the candidate-grid lattice spacing (5 km), the tile-cache cap (2048 entries), the GEO.013 "
        "picking tolerances (12/8 px) and the layer-registry limits (2,000-symbol ceiling, z band "
        "0..23) — 16 parameters in 6 families, each with its unit and its proposed value (P28 "
        "re-measures). SCHEMA CHECK 100%: the validator passes the committed file and fails all 11 "
        "seeded mutations (wrong type stamp, a policy key, non-ascending zoom thresholds, "
        "non-positive tolerance, non-positive spacing, fractional cache cap, negative picking "
        "tolerance, zero symbol ceiling, inverted z band, lost unit, non-number value). The "
        "committed JSON is the EXACT serialization of the frozen TS constant (byte-equal, "
        "JSON.stringify(x, null, 1) + newline) and is manifest-pinned (sha256 + bytes + the 16-"
        "parameter census in data/geo/manifest.json). ZERO HARD-CODED VALUES IN SOURCE (the "
        "parameter audit): lod.ts and candidate-grid.ts DERIVE their exported constants from "
        "MAP_CONFIG value-for-value; the render-map modules (boundary matrix: render-map -> "
        "contracts only, no sim-data imports) take every tuning value as a REQUIRED constructor "
        "option — createTileCache({maxEntries}), createLayerRegistry({symbolSetLimit, zIndexMin, "
        "zIndexMax}) with the typed RM-LAYER-BAD-CONFIG refused-registry pattern for a "
        "misconfiguration — so no default can drift from the file; the adapter (WBS-008057) reads "
        "this committed file at init and injects. Riding the same wave (the post-close quality "
        "review of wave 10): layer-api.ts now stores DEEP-FROZEN PRIVATE COPIES of registered "
        "geometries and symbol specs (mutating the caller's objects — or a snapshot's — can never "
        "corrupt the registry; the documented copy guarantee is enforced by construction), the "
        "misused error codes were split into RM-LAYER-BAD-KIND / RM-LAYER-BAD-GEOMETRY, and "
        "setLayerColors reports the total live assignments across every layer the batch touched; "
        "TC-0442 grew to 34 cases locking exactly these guarantees. Same wave: tile-cache "
        "documentation precision (the refused cache's error-free shapes; the invalid-key counting "
        "rule)."
    ),
}

INDEPENDENT = {
    "WBS-008034": (
        "☑ P05-RV-11 PASS (R1..R6): R1 the parameter table re-typed independently in python from "
        "the spec is byte-equal to the committed JSON and to the TS constant's serialization; R2 a "
        "python re-implementation of the schema rules passes the committed file and fails all 11 "
        "python-recreated mutations; R3 the python census counts exactly 16 parameters and the "
        "manifest pin (sha256/bytes/census) matches the file on disk, with the TS validator's own "
        "census agreeing; R4 a fresh python deny-list scan of lod/candidate-grid/tile-cache/"
        "layer-api/picking sources finds zero hard-coded tuning literals with the config table "
        "carrying every literal as the positive control; R5 a fresh node script drives the real "
        "selectLodTier at all 9 config-implied boundary edges (classes match python's prediction "
        "from the config alone) and both domain ends refuse outside; R6 a fresh node script builds "
        "the real cache/registry/picker from the committed values — 2049 puts hold the cap with "
        "exactly 1 capacity eviction and the LRU key gone, the 2001st symbol refuses "
        "RM-LAYER-SYMBOL-LIMIT, the z band accepts its own bounds and refuses one past the top, "
        "and the 12/8 px picking boundaries catch/include/miss exactly as the config implies."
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
assert flipped == 1, "expected to flip exactly 1 row"

# ------------------------------------------------------------ test catalog --
tc = wb["10_TEST_CATALOG"]
last_row = max(r[0].row for r in tc.iter_rows(min_row=2) if r[0].value)

TC_ROWS = [
    [
        "TC-0445", "WBS-008034", "GEO", "P05", "UT,DA",
        "The map tuning parameter file — the single source of every GEO tuning value "
        "(WBS-008034)",
        "unit+data-audit: the byte-equality lock (committed JSON == the frozen TS constant); the "
        "manifest pin (sha256/bytes/census); the schema check over all 6 families and 16 "
        "parameters; the 11 seeded mutations; the lod/candidate-grid derivation locks "
        "value-for-value; THE PARAMETER AUDIT (zero hard-coded tuning values in consumer source, "
        "required options in render-map); validator purity on deep clones",
        "the committed file passes the schema 100% (16 parameters, each with unit + proposed "
        "value); every mutation fails and names its check; the consumers derive from MAP_CONFIG "
        "and the audit finds no tuning literal outside map-config.ts",
        "Y", "PASS", "2026-12-31", "packages/sim-data/geo/tests/map-config.test.ts",
    ],
    [
        "TC-0446", "WBS-008034", "GEO", "P05", "UT",
        "The render-map wiring of the committed map-config — required options driven by the "
        "file (WBS-008034)",
        "unit: the committed values drive the real modules — the cache cap (2049 puts -> the cap "
        "holds, 1 capacity eviction, the LRU key gone); the symbol ceiling (limit ok, limit+1 "
        "refused RM-LAYER-SYMBOL-LIMIT); the z band (bounds accepted, one past the top refused "
        "RM-LAYER-BAD-Z-INDEX); the misconfigured registry (inverted band -> every operation "
        "RM-LAYER-BAD-CONFIG, snapshot empty); the GEO.013 tolerances (11.9 px catch, exact 12 "
        "inclusive, 12.1 falls to the city tier); the six-parameter census",
        "every tuning option behaves exactly as the committed file says — the wiring is total "
        "(no parameter is a dead letter) and no default exists to drift",
        "Y", "PASS", "2026-12-31", "packages/render-map/tests/map-config-wiring.test.ts",
    ],
]
for i, values in enumerate(TC_ROWS):
    r = last_row + 1 + i
    for j, v in enumerate(values):
        tc.cell(row=r, column=j + 1, value=v)
print("TC rows appended:", len(TC_ROWS), "at rows", last_row + 1, "..", last_row + len(TC_ROWS))

# ------------------------------------------- TC-0442 count refresh (30 -> 34) --
tc442_row = None
for r in tc.iter_rows(min_row=2, max_row=tc.max_row):
    if r[0].value == "TC-0442":
        tc442_row = r[0].row
        break
assert tc442_row is not None, "TC-0442 row not found"
tc.cell(row=tc442_row, column=6, value=(
    "The map layer/style API — the 34-case contract test (WBS-008031; 30 at wave-10 close + 4 "
    "post-close isolation cases)"
))
tc.cell(row=tc442_row, column=7, value=(
    "contract: 30 numbered cases over registerLayer/replace, batch setLayerColors (atomic "
    "unknown-ID and colour-format refusals with offending indices), setSymbols (kind check, "
    "ceiling, malformed/duplicate refusals), unregister, query, the (zIndex, id) snapshot order, "
    "stats, input copying and the JSON round-trip + 4 post-close isolation cases: the caller's "
    "geometry mutation after register leaves the registry unchanged, the caller's symbol "
    "mutation after setSymbols likewise, the snapshot's geometry is frozen (mutation throws, "
    "registry intact) and a multi-layer colour batch reports the total live assignments across "
    "every touched layer"
))
tc.cell(row=tc442_row, column=8, value=(
    "34 of 34 contract cases pass; unknown-ID rejection is atomic (nothing applied); the draw "
    "order is (zIndex asc, id asc) regardless of registration order; every public output is "
    "plain data (JSON round-trip equal); registered geometries/symbols are isolated deep copies "
    "and snapshots share frozen private copies only"
))
tc.cell(row=tc442_row, column=11, value="2026-12-31")
print("TC-0442 row refreshed at row", tc442_row)

# ---------------------------------------------------------------- changelog --
ch = wb["12_CHANGELOG"]
last_ch = max(r[0].row for r in ch.iter_rows(min_row=2) if r[0].value)

CHG_038 = [
    "CHG-038",
    "2026-12-31",
    "v1.28",
    "Wave completion",
    "P05 wave 11 — the map tuning parameter file (WBS-008034): the single committed source of "
    "every map tuning parameter (data/geo/map-config.json, the exact serialization of the frozen "
    "MAP_CONFIG constant, manifest-pinned) — zoom domain and class thresholds, per-tier "
    "simplification tolerances, the candidate-grid spacing, the tile-cache cap, the GEO.013 "
    "picking tolerances and the layer-registry limits: 16 parameters in 6 families, each with "
    "unit and proposed value, schema-checked 100% with all 11 seeded mutations refused. The "
    "consumers derive (lod/candidate-grid import MAP_CONFIG value-for-value) or inject (the "
    "render-map modules take REQUIRED options — no defaults to drift; a misconfigured registry "
    "is the typed refused-registry RM-LAYER-BAD-CONFIG) — the parameter audit proves ZERO tuning "
    "values hard-coded in consumer source. Riding the wave, the post-close quality review of "
    "wave 10 closed four findings in layer-api/tile-cache: registered geometries and symbols are "
    "now DEEP-FROZEN PRIVATE COPIES (the documented copy guarantee holds by construction — "
    "mutating the caller's objects or a snapshot's can never corrupt the registry), the misused "
    "error codes were split into RM-LAYER-BAD-KIND/RM-LAYER-BAD-GEOMETRY, setLayerColors "
    "reports the total live assignments across every layer the batch touched, and the tile-cache "
    "documentation states the refused-cache and invalid-key counting rules precisely. TC-0445/"
    "TC-0446 registered (13 tests in 2 suites); TC-0442 grew to 34 cases.",
    "WBS-008034",
    "P05/GEO: every map tuning value now lives in one auditable file — P28 re-tunes the file, "
    "never the code, and the MapLibre adapter (WBS-008057, next per the plan) has its injection "
    "contract fixed: it reads this file at init and drives the cache/registry/picker options. "
    "The layer registry's isolation guarantee is now structural (frozen copies), closing the "
    "one real defect the post-close review of wave 10 found.",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_038):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-038 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
