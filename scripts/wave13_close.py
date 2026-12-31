#!/usr/bin/env python3
"""wave13_close.py — P05 wave 13 workbook flip: WBS-008058 -> COMPLETED &
VERIFIED, the TC-0448 registration in 10_TEST_CATALOG, and CHG-040 in
12_CHANGELOG (v1.30)."""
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
    "WBS-008058": (
        "TC-0448 green in repo suite (43 tests across 4 files, apps/desktop/tests/ — the desktop-edge "
        "map suite joins the repo fast-test suite) + the real-map scripted session artifact "
        "apps/desktop/artifacts/base-map-session.json (GEO-BASEMAP-SESSION-v1, PASS 6/6 checks) + "
        "apps/desktop/src/map/*: the base world map view in the UI shell assembled from four focused "
        "modules. (1) bind-maplibre-engine.ts — the desktop-edge binding of a REAL MapLibre GL JS "
        "map (maplibre-gl@6.22.0, the pinned root dep) to the engine port of WBS-008057: DUMB "
        "ARG-SHUFFLING and ZERO GAME LOGIC (every port method forwards verbatim or copies a plain-"
        "data return value), the failure discipline of the port contract honoured (a synchronous "
        "MapLibre throw NEVER escapes — it becomes an onEngineError report; the map's own 'error' "
        "events route into the same channel from construction; a missing or non-GeoJSON source is "
        "reported, never thrown; the read methods stay unguarded because the adapter guards every "
        "read itself), event wiring moveend->onCameraSettled / mousemove+e.point->onPointerMove / "
        "onFrameStats accepted and never fired (no per-frame hook under MapLibre, documented), and "
        "ZERO maplibre-gl imports — the structural MapLibreMapLike slice is type-proved against the "
        "real map at the session entry call site (tsc) and satisfied by the suite's recording fakes. "
        "(2) base-map-data.ts — the committed datasets as validated layers: provinces.geojson (4,589 "
        "admin-1 features, ids String(neId)) + borders.geojson (252 entities, ids countryKey) through "
        "the geo package's frozen all-or-nothing batch loaders, then a REAL per-vertex narrowing to "
        "the render-map readonly-pair shape (exactly two finite numbers per vertex, the offending "
        "path named in the typed refusal — not a cast), z placement provinces=band floor / borders="
        "floor+1 (two distinct slots required, degenerate bands refused). (3) base-map-view.ts — the "
        "assembly: bound engine + the three committed map-config families (registry/picking/zoom "
        "injected as REQUIRED options, nothing defaults) + the validated layers + a validated boot "
        "camera into createMapLibreAdapter; a registry refusal aborts the whole assembly (never a "
        "partial map); the tracked camera follows the adapter's camera-changed payloads (one truth "
        "for both input paths). (4) keyboard-camera.ts — the KEYBOARD input path: exactly five keys "
        "(arrows pan by the current class step clamped to WGS84 bounds, +/- step the zoom class "
        "1..4, Home resets to the boot camera), modifiers ignored, the PENDING-base semantics "
        "(every issued move becomes the working camera immediately — consecutive keys and "
        "auto-repeat compound on absolute targets; every camera-changed payload OVERWRITES it — a "
        "pointer drag or wheel re-syncs the keyboard base; no drift), edge-owned interaction "
        "parameters as REQUIRED options (pan steps per class + animation length — deliberately NOT "
        "map tuning: the committed map-config froze the engine-side families and keyboard feel is "
        "the shell's input concern per the spec ownership table), the misconfigured controller is "
        "the silent controller (zero moves, zero throws), dispose total (listener + adapter "
        "subscription). ACCEPTANCE (the workbook's three clauses, all evidence-backed): 'View "
        "renders 4,500 provinces with recolour applied to 100% of provinces in 1 scripted update' — "
        "the real-map session over SwiftShader Chromium rendered the full committed dataset (4,589 "
        ">= 4,500) and recoloured 4,589/4,589 provinces from ONE setLayerColors call (first batch "
        "17.7 ms; getFeatureState full readback of every province; 13,500/13,500 seeded spot checks "
        "across the 27 scripted batches; promoteId string ids verified on the real engine); 'pan and "
        "zoom work by pointer and keyboard (2 input paths)' — REAL Playwright input on the map "
        "canvas (2 drags + 2 wheel clicks: camera moved -18.463deg/0.36 continuous zoom and settled "
        "through camera-changed) and to the document (Home reset + 2 arrow pans + zoom step +/- + "
        "Home: 6 deterministic setCamera moves, camera back at the boot camera, settled through "
        "camera-changed); '0 unhandled exceptions in a 5 min scripted session' — 300,470 ms of "
        "seeded mixed ops (182 ops: drags, wheel zooms, keyboard moves, 27 recolour batches) with "
        "ZERO window errors and ZERO unhandled rejections, zero render-error events, zero engine "
        "errors during boot, 131 camera-changed settles, 34 pick-hover/province-hovered events. "
        "Environment honesty per PRF#gates: SwiftShader software WebGL, a pre-reference signal — "
        "the artifact records the real GPU driver string. The unit suite (43 tests) locks the "
        "protocol with recording fakes: binding arg-shuffling exactness (15), the data pipeline "
        "with synthetic refusals + REAL-dataset locks (12), the view assembly incl. the ONE-batch "
        "4,589-province recolour over a recording engine (6), the keyboard path incl. pending-base "
        "compounding and clamps (10)."
    ),
}

INDEPENDENT = {
    "WBS-008058": (
        "☑ P05-RV-13 PASS (R1..R6): R1 a fresh node script drove the REAL committed datasets "
        "through buildBaseMapLayers and re-counted the outputs independently in python — 4,589 "
        "province features with unique String(neId) ids and 252 border features, layer kinds/z "
        "placement exactly as the acceptance expects; R2 the session artifact's own numbers were "
        "re-derived in python from the raw counters (27 batches x 500 spots = 13,500 checked = "
        "matched; the 4,589 full readback equals the committed dataset size) and the artifact's "
        "5-field shape validated against the harness contract; R3 the driver's six named checks "
        "were re-evaluated from the recorded runStatistics in a fresh python pass — all six PASS "
        "from the raw numbers, not from the driver's own verdict; R4 tsc proved the structural "
        "MapLibreMapLike slice against the real maplibregl.Map at the session call site (the "
        "getSource Source-union mismatch was CAUGHT by the type check in-wave and fixed by the "
        "unknown-return + runtime narrowing design — the binding now reports a wrong-kind source "
        "through the engine-error channel instead of pretending the type system can know); R5 "
        "three real defects were found and fixed by the in-session strict review before close: "
        "the MapLibre v6 'load' race (the style loads in milliseconds — the listener is now "
        "subscribed immediately after Map construction, not after the dataset fetches), the "
        "keyboard controller's dispose leak (the adapter camera-changed subscription is now "
        "unsubscribed — dispose is total), and the view's unvalidated boot camera (a malformed "
        "camera would have refused the engine move but poisoned the tracked seed — now validated "
        "up front with the full field checks); R6 the promoteId string-id recolour path was "
        "verified EMPIRICALLY on the real engine — the full getFeatureState readback of all 4,589 "
        "provinces matched 100% under maplibre-gl 6.22.0, closing the open question the wave-12 "
        "adapter left to this task."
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
        "TC-0448", "WBS-008058", "GEO", "P05", "UT,IT",
        "The base world map view in the UI shell — the desktop-edge engine binding, the validated "
        "base layers, the view assembly, the keyboard camera path and the real-map scripted session "
        "(WBS-008058)",
        "unit: 43 tests across 4 files over recording fakes — the binding's arg-shuffling exactness "
        "(every port method forwards verbatim; a synchronous MapLibre throw becomes an onEngineError "
        "report and never escapes; the map's 'error' events route into the channel; setGeoJsonData "
        "narrows the source at run time and reports missing/non-GeoJSON sources; moveend/mousemove "
        "wiring; onFrameStats accepted and never fired; plain-data read copies), the data pipeline "
        "(synthetic shape/loader/vertex/z-band refusals with the offending path named + REAL-dataset "
        "locks: 4,589 + 252 features build clean, unique String(neId) ids, polygonal geometries, "
        "byte-faithful spot ring, determinism), the view assembly (config-injected adapter, boot "
        "camera jump at the class-1 band lower bound, tracked camera follows camera-changed "
        "payloads, registry refusals abort with zero engine writes, malformed options refused, the "
        "ONE-BATCH 4,589-province recolour over the real committed dataset through a recording "
        "engine) and the keyboard path (per-class pan steps, WGS84 clamps, zoom class steps with "
        "domain clamping, Home reset, modifier/unknown-key ignores, the pending-base compounding "
        "with settle re-sync, the silent misconfigured controller, total dispose, movesIssued "
        "telemetry). integration: the real-map scripted session artifact "
        "(apps/desktop/artifacts/base-map-session.json, GEO-BASEMAP-SESSION-v1) — the REAL modules "
        "+ the REAL maplibre-gl 6.22.0 on the REAL committed datasets over SwiftShader Chromium: "
        "4,589 provinces rendered, 4,589/4,589 recoloured in ONE scripted update (17.7 ms first "
        "batch, full getFeatureState readback), pointer path (real drags + wheel: camera moved and "
        "settled), keyboard path (6 deterministic setCamera moves from the boot camera), 300.5 s "
        "scripted session with 182 mixed ops and 27 recolour batches — 0 window errors, 0 unhandled "
        "rejections, 0 render-error events, 13,500/13,500 seeded spot readbacks",
        "43 of 43 unit cases pass + the 6/6 session checks PASS (render-provinces-4500, "
        "recolour-100-one-update, pan-zoom-pointer, pan-zoom-keyboard, zero-unhandled-5min, "
        "recolour-spot-readbacks); every tuning value injected from the committed map-config "
        "(registry 3 + picking 2 + zoom 5) or the edge-owned interaction options (keyboard pan "
        "steps + animation) — nothing defaults inside",
        "Y", "PASS", "2026-12-31",
        "apps/desktop/tests/bind-maplibre-engine.test.ts; apps/desktop/tests/base-map-data.test.ts; "
        "apps/desktop/tests/base-map-view.test.ts; apps/desktop/tests/keyboard-camera.test.ts; "
        "apps/desktop/scripts/base-map-session.mjs (session driver)",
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

CHG_040 = [
    "CHG-040",
    "2026-12-31",
    "v1.30",
    "Wave completion",
    "P05 wave 13 — the base world map view in the UI shell (WBS-008058): the desktop edge binds a "
    "REAL MapLibre GL JS map (the pinned maplibre-gl 6.22.0) to the WBS-008057 engine port with "
    "dumb arg-shuffling and zero game logic, assembles the view from the committed map-config "
    "families and the committed datasets (4,589 provinces + 252 border entities through the frozen "
    "geo batch loaders with a real per-vertex narrowing), and adds the KEYBOARD camera path "
    "(arrows/+/-/Home with the pending-base semantics — consecutive keys compound on absolute "
    "targets, every camera-changed payload re-syncs the base; edge-owned interaction parameters as "
    "required options, deliberately outside the frozen map tuning). Acceptance 100% on the real-map "
    "scripted session over SwiftShader Chromium (GEO-BASEMAP-SESSION-v1, PASS 6/6): 4,589 provinces "
    "rendered (>= the 4,500 clause), recolour applied to 100% of provinces in ONE scripted "
    "setLayerColors update (17.7 ms first batch, full getFeatureState readback 4,589/4,589, "
    "13,500/13,500 seeded spot checks across 27 batches — the promoteId string-id path verified on "
    "the real engine), pan and zoom by pointer (real Playwright drags + wheel) and keyboard (6 "
    "deterministic setCamera moves), 0 unhandled exceptions over the 300.5 s scripted session (182 "
    "mixed ops, 0 render-errors, 131 camera settles, 34 hover events). The unit suite TC-0448 (43 "
    "tests in 4 files — the desktop package joins the repo fast-test suite; the vitest include, "
    "test-fast.yml and coverage sourceInclude were extended, apps/desktop ungated per the coverage "
    "config) locks the protocol with recording fakes. Three real defects were caught and fixed "
    "in-wave by the strict review: the MapLibre v6 'load' race (the listener is now subscribed "
    "immediately after Map construction — the trivial background style loads long before the "
    "dataset fetches finish), the keyboard controller's dispose leak (the adapter subscription is "
    "now unsubscribed), and the view's unvalidated boot camera (now fully validated up front). "
    "Environment honesty per PRF#gates: SwiftShader software WebGL is a pre-reference signal — "
    "the engine decision stays queued for the reference machine (ADR-0007).",
    "WBS-008058",
    "P05/GEO: the base world map is live at the desktop edge — the remaining M03 map tasks build "
    "on it (the zoom transition controller WBS-008059 next per the plan, then the province "
    "identity continuity test WBS-008060 and the pick-to-selection integration WBS-008061; the "
    "final engine decision on the reference machine per ADR-0007, with the PixiJS path AUTO-053 "
    "behind the same RenderMap contract if the gates fail).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_040):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-040 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
