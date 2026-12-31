#!/usr/bin/env python3
# wave12_close.py — P05 wave 12 workbook flip: WBS-008057 -> COMPLETED &
# VERIFIED, the TC-0447 registration in 10_TEST_CATALOG, and CHG-039 in
# 12_CHANGELOG (v1.29).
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
    "WBS-008057": (
        "TC-0447 green in repo suite (35 tests: the 30-case contract + 5 post-close hardening cases, "
        "packages/render-map/tests/maplibre-adapter.test.ts) + "
        "packages/render-map/src/maplibre-adapter.ts: the MapLibre GL JS adapter behind the RenderMap "
        "interface — ALL SIX methods of GEO.010 (addLayer/setLayerColors/setSymbols/pick/setCamera/on) "
        "plus the five RenderMap events (layer-ready/camera-changed/pick-hover/render-error/frame-stats) "
        "implemented over a project-owned PLAIN engine port (MapLibreEngine: addSource/removeSource/"
        "addStyleLayer/removeStyleLayer/setGeoJsonData/setFeatureState/jumpTo/easeTo/getCenter/getZoom/"
        "project + four on* subscriptions) — ZERO maplibre-gl imports anywhere in the package, so no "
        "engine-package type can appear in a public signature (the desktop edge binds the real map with "
        "dumb arg-shuffling in WBS-008058; the contract suite binds a recording fake). The wave-10 "
        "foundation is composed, not duplicated: the layer registry (WBS-008031) is the single "
        "layer-state store, the pure GEO.013 hit-test (WBS-008032) answers pick, the map event hub "
        "(WBS-008033) carries the three domain events with the adapter as producer (exposed as "
        "mapEvents; view-changed follows camera-changed, province-hovered follows pick-hover). "
        "ACCEPTANCE 100%: the 30/30 contract cases (the acceptance's 30 of 30, plus 5 hardening "
        "cases locking the defensive paths — unusable frame statistics, an unreadable/out-of-bounds "
        "engine camera, engine throws in the per-frame paths healed by the next addLayer, the refused "
        "adapter's event channel, mid-emit self-unsubscribe delivery), 100% of RenderMap methods "
        "(0 missing — counted by reflection in the review), 0 MapLibre types in public signatures "
        "(source scan + JSON round-trips of every output). ENGINE SYNC: addLayer re-syncs the FULL "
        "engine content in the canonical (zIndex asc, id asc) order — removal newest-first, re-add in "
        "snapshot order, LIVE COLOURS RE-APPLIED (a fresh source starts with empty feature states; a "
        "same-id replace is colourless per the registry's full-replace semantics); per-frame paths stay "
        "incremental — one setFeatureState per colour update (the ADR-0007 gate-3 batched recolour "
        "protocol, 0.6ms/4,500 provinces in the spike) and one setGeoJsonData per symbol-set replace. "
        "CAMERA: GEO zoom classes 1..4 map to continuous zoom via the committed map-config zoom family "
        "ONLY (class -> the LOWER bound of its band; continuous -> class by the half-open bands "
        "[min,world)/[world,regional)/[regional,province)/[province,max]); animateMs 0 jumps, > 0 "
        "eases over exactly that duration; engine longitudes canonicalised into [-180,180) (a real "
        "MapLibre camera keeps an unwrapped longitude during long pans) and a settle emits "
        "camera-changed + view-changed only when the PAYLOAD (centre + class) changes. PICK: pure per "
        "(query, camera) — the screen-space world is cached and rebuilt only on structural mutation or "
        "camera change; invisible layers and non-fill kinds never participate; hover dedupes on target "
        "identity and re-picks on camera settle and on structural change under a static cursor. TYPED "
        "REFUSALS everywhere (rule 6 — nothing fails silently): the registry's RM-LAYER-* and the "
        "picker's RM-PICK-* pass through, the adapter adds RM-AD-EVENT-UNKNOWN-TYPE/EVENT-BAD-HANDLER/"
        "CAMERA-BAD-CENTER/CAMERA-BAD-ZOOM/CAMERA-BAD-ANIMATION/ENGINE-ERROR/BAD-FRAME-STATS; addLayer "
        "failures reject with the full typed error AND emit render-error. REFUSED-ADAPTER pattern: "
        "misconfigured options (bad tolerances, a non-ascending zoom band, a missing engine/registry) "
        "never throw at construction — every data method refuses RM-AD-BAD-CONFIG (recoverable false) "
        "while the event channel stays fully functional (the only observability into the refusals). "
        "ENGINE GUARD: an engine throw becomes RM-AD-ENGINE-ERROR and the next addLayer heals partial "
        "state (the full re-sync). The tile cache (WBS-008030) stays unwired ON PURPOSE: this adapter "
        "renders whole-layer GeoJSON sources (the spike-verified MapLibre path) and tiling + cache "
        "consumption land with WBS-008058/P28, which own the slicing scheme the cache keys assume."
    ),
}

INDEPENDENT = {
    "WBS-008057": (
        "☑ P05-RV-12 PASS (R1..R6): R1 the method census counted the built adapter BY REFLECTION in a "
        "fresh node script — 6/6 RenderMap methods, 0 missing, the mapEvents hub exposed; R2 a fresh "
        "counting spy (no stack emulation, different from the suite's fake) drove 4 engine syncs while "
        "python predicted EVERY interaction sequence from the layer kinds alone — addSource/"
        "addStyleLayer/removeStyleLayer/removeSource sequences, the canonical (zIndex, id) re-add "
        "order, the live-colour re-apply in canonical featureId order and the colourless same-id "
        "replace all matched exactly; R3 python predicted the class->continuous lower bounds "
        "(0/5/8/11) and the continuous->class edges from the committed map-config alone and a fresh "
        "node script confirmed every jumpTo/easeTo zoom plus 7 settle edge probes (4.9/5.0/7.9/8.0/"
        "10.9/11.0/21.9) deduping to exactly the python-predicted payload transitions; R4 50 FRESH "
        "seeded points (seed 20270101, never used by the suite) + 10 targeted boundary/priority probes "
        "over a 24-province/8-city/8-symbol world under a scaled linear projection — a pure-python "
        "re-implementation of the GEO.013 table (12/8 px, smallest-id tie-break, even-odd rings) "
        "predicted 60/60 outcomes (47 province / 7 symbol / 2 city / 4 none); R5 a python source scan "
        "found zero engine-package imports and a fresh node script observed one event of every "
        "RenderMap type, each JSON-round-trip safe; R6 a fresh node script built the adapter with an "
        "INVERTED zoom band — addLayer rejects, the four other data methods emit RM-AD-BAD-CONFIG, "
        "pick answers none and the engine is never touched, exactly as python predicted."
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
        "TC-0447", "WBS-008057", "GEO", "P05", "UT,IT",
        "The MapLibre adapter behind the RenderMap interface — the 30-case contract + 5 hardening cases (WBS-008057)",
        "contract: 30 numbered cases over the six RenderMap methods and five events against a "
        "recording fake engine — addLayer (plain handle, engine source/style docs with promoteId + "
        "baked visibility, canonical (zIndex, id) draw order, the full-replace re-sync with live-"
        "colour re-apply, typed rejections with zero engine calls, layer-ready exactly once), batch "
        "setLayerColors (one setFeatureState per update, atomic unknown-ID/colour refusals, "
        "transparent legal, empty no-op), setSymbols (collection replace with promoted ids, the "
        "committed ceiling, kind/malformed refusals), pick (projection through the engine, priority "
        "tiers, cross-layer tie-breaks, invisibility + non-fill exclusion, purity per camera with "
        "re-projection, the typed tolerance refusal), setCamera (class->band-lower-bound mapping from "
        "the committed config, jump vs ease by animateMs, typed centre/zoom/animation refusals), the "
        "events (settle -> camera-changed + view-changed with class math, longitude canonicalisation "
        "and payload dedupe, pick-hover lifecycle + province-hovered mapping + dedupe, frame-stats "
        "forward + engine error and throw paths, on() validation + idempotent unsubscribe) and the "
        "adapter-level guarantees (the misconfigured refusal pattern with a functional event "
        "channel, zero engine-package imports by source scan) + 5 post-close hardening cases: "
        "unusable frame statistics refused RM-AD-BAD-FRAME-STATS, an unreadable/out-of-bounds engine "
        "camera answered with none + RM-AD-ENGINE-ERROR (settle emits nothing), engine throws in the "
        "per-frame paths healed by the next addLayer (the registry keeps the symbols), the refused "
        "adapter's event channel validating and delivering, and mid-emit self-unsubscribe still "
        "receiving the in-flight event (snapshot delivery)",
        "35 of 35 cases pass (30 contract + 5 hardening); the adapter implements 100% of RenderMap "
        "methods (0 missing); 0 MapLibre types in public signatures (no engine-package import, every "
        "output JSON round-trip safe); every tuning value injected from the committed map-config "
        "(zoom family 5 + layerRegistry 3 + picking 2 — the wiring is total)",
        "Y", "PASS", "2026-12-31", "packages/render-map/tests/maplibre-adapter.test.ts",
    ],
]
for i, values in enumerate(TC_ROWS):
    r = last_row + 1 + i
    for j, v in enumerate(values):
        tc.cell(row=r, column=j + 1, value=v)
print("TC rows appended:", len(TC_ROWS), "at row", last_row + 1)

# ---------------------------------------------------------------- changelog --
ch = wb["12_CHANGELOG"]
last_ch = max(r[0].row for r in ch.iter_rows(min_row=2) if r[0].value)

CHG_039 = [
    "CHG-039",
    "2026-12-31",
    "v1.29",
    "Wave completion",
    "P05 wave 12 — the MapLibre GL JS adapter behind the RenderMap interface (WBS-008057): all six "
    "RenderMap methods of GEO.010 plus the five RenderMap events, implemented over a project-owned "
    "PLAIN engine port with zero maplibre-gl imports anywhere in the package (a real map binds at the "
    "desktop edge with dumb arg-shuffling in WBS-008058; the suite binds a recording fake). The "
    "wave-10 foundation is composed: the layer registry as the single layer-state store, the pure "
    "GEO.013 hit-test answering pick, the map event hub with the adapter as producer. Acceptance "
    "100%: the 30/30 contract suite (TC-0447), 100% of methods (0 missing, counted by reflection) "
    "and 0 MapLibre types in public signatures (source scan + JSON round-trips). Engine sync is a "
    "full deterministic re-sync in canonical (zIndex, id) order with live-colour re-apply; the "
    "per-frame paths stay incremental (setFeatureState per colour, one setGeoJsonData per symbol "
    "set). Camera classes map to continuous zoom ONLY through the committed map-config zoom family; "
    "engine longitudes are canonicalised into [-180, 180); settles emit on payload change only. "
    "Every failure is a typed render-error (registry RM-LAYER-* and pick RM-PICK-* pass through, the "
    "adapter adds the RM-AD-* family); a misconfigured adapter is the always-refusing adapter with a "
    "fully functional event channel; an engine throw becomes RM-AD-ENGINE-ERROR and the next addLayer "
    "heals partial state. The tile cache stays unwired on purpose (tiling lands with WBS-008058/P28, "
    "which own the slicing scheme).",
    "WBS-008057",
    "P05/GEO: the map engine is now behind the swap-safe contract — the PixiJS fallback (AUTO-053) "
    "would implement the same six methods against the same foundation, and the base world view "
    "(WBS-008058, next per the plan) assembles the real map by binding a MapLibre GL JS map to the "
    "engine port and injecting the committed map-config values.",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_039):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-039 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
