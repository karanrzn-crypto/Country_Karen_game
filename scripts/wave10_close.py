#!/usr/bin/env python3
# wave10_close.py — P05 wave 10 workbook flip: WBS-008030/008031/008032/008033
# -> COMPLETED & VERIFIED, TC-0441..TC-0444 registrations in 10_TEST_CATALOG,
# CHG-037 in 12_CHANGELOG.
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
    "WBS-008030": (
        "TC-0441 green in repo suite (10 tests, packages/render-map/tests/tile-cache.test.ts) + "
        "cache/tile-cache.ts: the generic LRU-by-access-order tile store keyed by zoom tier (the four GEO "
        "zoom classes 1..4) + integer tile coordinates, where every put DECLARES the provinces its content "
        "derives from; invalidating one province (colour or ownership change) evicts EXACTLY the tiles "
        "that list it and nothing else, reported in canonical (tier, x, y) order. ACCEPTANCE BUDGET: on a "
        "synthetic tiling with shared-border tiles, a one-province change touches at most 4 tiles per zoom "
        "tier (asserted per tier). HIT RATE: the 1,000-step replay keeps >= 90% (98.0% — exactly the 20 "
        "scripted cold misses, 0 unexpected). 0 STALE TILES: the 1,000-change loop — after every "
        "invalidation every evicted key misses and every survivor returns its exact payload. An "
        "invalidated key is removed from both the entry table and the per-province index (staleness is "
        "impossible by construction). An empty province declaration is the typed refusal "
        "RM-CACHE-NO-PROVINCES (a tile nobody owns could never be invalidated — the floor-guard pattern). "
        "Bad tier/coords/cap are typed refusals; LRU recency is ACCESS ORDER, never wall time; the "
        "proposed 2,048-entry cap is re-tuned by P28 through map-config (WBS-008034)."
    ),
    "WBS-008031": (
        "TC-0442 green in repo suite (30 tests — the contract test, packages/render-map/tests/layer-api.test.ts) "
        "+ src/layer-api.ts: the typed, engine-free registry behind the RenderMap layer methods — "
        "registerLayer (add or FULL replace with version bump), setLayerColors (BATCH and ATOMIC: one "
        "unknown layer/feature id or malformed colour refuses the whole update and nothing is applied — "
        "interface rule 3; the refusal lists the offending update indices), setSymbols (full replace on "
        "city/dynamic-symbol layers, the proposed 2,000-symbol ceiling of the spec, unique ids, "
        "WGS84-validated positions), unregisterLayer, queryLayer (defensive snapshot) and getSnapshot — "
        "the engine-facing draw order (zIndex asc, then id asc), deterministic regardless of registration "
        "order. The z-index band 0..23 (ADR-0007 gate 2); colour format '#RRGGBB' or 'transparent'; "
        "registered specs are COPIES (mutating the caller's array cannot corrupt the registry). "
        "CONTRACT ACCEPTANCE: exactly 30 of 30 numbered contract cases pass, unknown-ID rejection "
        "included, and 0 engine types in public signatures — every output survives a JSON round-trip "
        "unchanged (plain data only)."
    ),
    "WBS-008032": (
        "TC-0443 green in repo suite (12 tests, packages/render-map/tests/picking.test.ts) + src/picking.ts: "
        "the GEO.013 priority table as a PURE function — dynamic symbol (tolerance 12 px, proposed) beats "
        "city symbol (8 px, proposed) beats province fill (point-in-polygon, tolerance 0); the tie-break "
        "among same-priority candidates is the SMALLEST stable id (string compare) — deterministic and "
        "render-order independent. ACCEPTANCE: 1,000 scripted clicks over a 5x4 province grid with cities "
        "and dynamic symbols — 1,000 of 1,000 resolve to exactly one stable id, and 0 picks inside a "
        "province return a null id (100-point in-province sweep). The 50-of-50 overlap walk covers the "
        "full 8-row GEO.013 table (symbol x province, symbol x symbol, dynamic x city, city x city, city "
        "x province, province x province on a shared border, ocean none, boundary-distance symbol). "
        "Tolerances are inclusive (<= 12.0 hits, 12.01 misses; 8.0/8.01 for cities); invisible targets "
        "never take part (rule 5); province membership is even-odd over ALL rings so holes flip out; "
        "rect-select returns the (priority, id)-ordered list of in-box centres (overlap row 8). Purity: "
        "same query + same world => same result (rule 3). distancePx reported for symbols/cities, "
        "literally 0 for provinces."
    ),
    "WBS-008033": (
        "TC-0444 green in repo suite (9 tests, packages/render-map/tests/events.ts test file) + "
        "src/events.ts: the typed event hub for the three UIX-consumed map events — province-selected "
        "{provinceId}, province-hovered {provinceId | null} and view-changed {zoom 1..4, center WGS84} — "
        "with payloads holding ONLY stable ids and zoom/centre values (GEO-R12, interface rule 5): every "
        "payload survives a JSON round-trip (0 engine objects, asserted structurally). ACCEPTANCE: the "
        "100-interaction scripted walk emits EXACTLY ONE event per interaction per subscriber (100 of "
        "100: 25 selected + 50 hovered + 25 views, no double deliveries); handlers run in subscription "
        "order; the subscriber list is snapshotted at emit start (a handler unsubscribing itself "
        "mid-emit still receives the in-flight event, and is gone from the next emit); unsubscribe is "
        "idempotent; an event of one type never reaches subscribers of another. Typed refusals: unknown "
        "type, non-function handler, empty province id, zoom outside 1..4, centre outside WGS84 bounds — "
        "and a refused emit delivers NOTHING (no partial delivery)."
    ),
}

INDEPENDENT = {
    "WBS-008030": (
        "☑ P05-RV-10 PASS (R1+R2): a pure-python set-algebra model of the cache (no cache code) driven by "
        "a FRESH seeded script — 200 province invalidations over a 30-tile / 6-province world with shared "
        "tiles: the exact evicted key set of every change matches (200/200, worst deviation 0); a fresh "
        "2,000-op script: hits=1270, misses=376, invalidationEvictions=127 EXACTLY on both sides."
    ),
    "WBS-008031": (
        "☑ P05-RV-10 PASS (R5): a fresh seeded 8-layer register/colour script (30-op batch) — the "
        "python-computed (zIndex, id) snapshot order and the per-layer colour counts match the TS "
        "getSnapshot exactly."
    ),
    "WBS-008032": (
        "☑ P05-RV-10 PASS (R3+R4): 60 FRESH seeded scenarios re-judged by a hand-rolled python euclidean "
        "+ even-odd point-in-polygon (different code, same spec) — 60/60 winners match; 40 fresh "
        "same-priority overlaps with generated ids — 40/40 smallest-id winners match."
    ),
    "WBS-008033": (
        "☑ P05-RV-10 PASS (R6): a fresh seeded 150-interaction script (including refused emits) with a "
        "double-subscribed selected channel — the python-simulated delivery counts match EXACTLY "
        "(selected x2 = 34, hovered = 58, views = 25); refused emits deliver nothing on either side."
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
assert flipped == 4, "expected to flip exactly 4 rows"

# ------------------------------------------------------------ test catalog --
tc = wb["10_TEST_CATALOG"]
last_row = max(r[0].row for r in tc.iter_rows(min_row=2) if r[0].value)

TC_ROWS = [
    [
        "TC-0441", "WBS-008030", "GEO", "P05", "UT,PT",
        "The vector/tile cache with keyed invalidation: budget, replay hit rate, stale-free loop, LRU "
        "and the typed refusals (WBS-008030)",
        "unit+property: a synthetic tiling with shared-border tiles; the 1,000-step replay (hit-rate "
        "gate); the 1,000-change stale-free loop; LRU-by-access-order with capacity eviction; canonical "
        "key ordering; typed refusals (tier/coords/cap/empty province set)",
        "one-province invalidation touches <= 4 tiles per zoom tier and exactly the tiles listing it; "
        "hit rate 98% >= 90% over the 1,000-step replay with exactly the 20 scripted cold misses; 0 "
        "stale tiles in 1,000 changes; every eviction report in canonical order",
        "Y", "PASS", "2026-12-31", "packages/render-map/tests/tile-cache.test.ts",
    ],
    [
        "TC-0442", "WBS-008031", "GEO", "P05", "UT",
        "The map layer/style API — the 30-case contract test (WBS-008031)",
        "contract: 30 numbered cases over registerLayer/replace, batch setLayerColors (atomic unknown-ID "
        "and colour-format refusals with offending indices), setSymbols (kind check, 2,000 ceiling, "
        "malformed/duplicate refusals), unregister, query, the (zIndex, id) snapshot order, stats, input "
        "copying and the JSON round-trip",
        "30 of 30 contract cases pass; unknown-ID rejection is atomic (nothing applied); the draw order "
        "is (zIndex asc, id asc) regardless of registration order; every public output is plain data "
        "(JSON round-trip equal)",
        "Y", "PASS", "2026-12-31", "packages/render-map/tests/layer-api.test.ts",
    ],
    [
        "TC-0443", "WBS-008032", "GEO", "P05", "UT,PT",
        "Province/city/symbol picking with the GEO.013 priority table (WBS-008032)",
        "unit+property: 1,000 scripted clicks over a 5x4 grid world (cities/dynamic symbols); the "
        "50-of-50 overlap walk over the full 8-row table; inclusive tolerance boundaries; even-odd "
        "holes; invisibility; purity; rect-select; typed refusals",
        "1,000 of 1,000 clicks resolve to one stable id; 0 in-province picks return a null id; 50/50 "
        "overlap cases match the table (smallest-id tie-break); tolerances inclusive at 12.0/8.0 px; "
        "same query + same world => identical result",
        "Y", "PASS", "2026-12-31", "packages/render-map/tests/picking.test.ts",
    ],
    [
        "TC-0444", "WBS-008033", "GEO", "P05", "UT",
        "The map event hub: single-emission walk, snapshot contract and payload purity (WBS-008033)",
        "unit: the 100-interaction walk (25 selected + 50 hovered + 25 views) over 3 subscriber "
        "channels; subscription order; mid-emit self-unsubscribe; idempotent unsubscribe; JSON "
        "round-trip of every payload; typed refusals incl. refused-emits-deliver-nothing",
        "exactly one delivery per subscriber per emit (100 of 100, no doubles); handlers in "
        "subscription order; the in-flight event still delivered to a self-unsubscribing handler; every "
        "payload JSON-round-trips (0 engine objects)",
        "Y", "PASS", "2026-12-31", "packages/render-map/tests/events.test.ts",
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

CHG_037 = [
    "CHG-037",
    "2026-12-31",
    "v1.27",
    "Wave completion",
    "P05 wave 10 — the map render foundation block (WBS-008030, WBS-008031, WBS-008032, WBS-008033 — "
    "4 tasks): the vector/tile cache with keyed invalidation (zoom-tier + tile-coordinate keys, every "
    "put declares its provinces, one-province change evicts exactly the listed tiles — at most 4 per "
    "tier on the acceptance tiling — with canonical eviction reports, LRU-by-access-order, a 98% hit "
    "rate over the 1,000-step replay and 0 stale tiles in 1,000 changes), the layer/style API (typed "
    "register/replace, atomic batch colour updates with unknown-ID rejection and offending indices, "
    "the 2,000-symbol ceiling, the deterministic (zIndex, id) draw order, 30/30 contract cases, 0 "
    "engine types in public signatures), the GEO.013 picking hit-test (12/8/0 px tolerances, "
    "smallest-id tie-break, 1,000/1,000 scripted clicks, 50/50 overlap cases, even-odd holes, "
    "rect-select) and the map event hub (three stable-payload events, exactly one delivery per "
    "subscriber per emit, the mid-emit snapshot contract, refused emits deliver nothing). TC-0441/"
    "TC-0442/TC-0443/TC-0444 registered (61 tests in 4 suites, 807 ms); the render-map package leaves "
    "the empty-shell state (tsconfig cache/tests, package description updated).",
    "WBS-008030, WBS-008031, WBS-008032, WBS-008033",
    "P05/GEO: the RenderMap contract now has its engine-free foundation — cache, layer state, hit-test "
    "and events — all pure typed modules the adapter (WBS-008057) and the base world view "
    "(WBS-008058) build on. Next per the plan: the map tuning parameter file (WBS-008034, now "
    "unblocked by picking), then the MapLibre GL JS adapter (WBS-008057) and the base world map view "
    "(WBS-008058).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_037):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-037 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
