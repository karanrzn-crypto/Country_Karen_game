#!/usr/bin/env python3
"""wave14_close.py — P05 wave 14 workbook flip: WBS-008059 -> COMPLETED &
VERIFIED, the TC-0449 registration in 10_TEST_CATALOG, and CHG-041 in
12_CHANGELOG (v1.31)."""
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
    "WBS-008059": (
        "TC-0449 green in the repo suite (12 tests, packages/render-map/tests/zoom-controller.test.ts) + "
        "packages/render-map/src/zoom-controller.ts: the zoom transition controller between the continuous "
        "camera zoom and the four geometry tiers. (1) THE STATE MACHINE — every camera update (zoom + a "
        "caller-supplied FINITE, NON-DECREASING nowMs) resolves the desired tier class by the hysteresis "
        "rule: switch UP immediately at the band's upper edge (the GEO.003 row-1 transition rule — "
        "deterministic, no debounce), switch DOWN only when the zoom retreats MORE than the arc below the "
        "band's lower edge; the half-open dead band [boundary − 0.2, boundary) keeps the current tier, so a "
        "camera hovering at a boundary cannot thrash the view (the task's 'popping at level boundaries' "
        "risk); the up-climb runs before the down-climb and can never be undone by it (a zoom that just "
        "crossed an upper edge is >= that edge > lowerEdge − h), so the loop pair always terminates with "
        "exactly one class — 0 gaps by construction; multi-class jumps (1→4, 4→1) apply as ONE switch "
        "event — the camera never dwelt at the intermediate tiers. (2) THE RATE CAP — at most "
        "maxSwitchesPerSecond APPLIED switches in any half-open 1,000 ms window (t−1000, t] (4/second "
        "proposed, ASM-GEO-06); a blocked switch is DEFERRED, never dropped: pendingSwitch rises in the "
        "snapshot, the switch applies at the next update whose window has room — recomputed from the "
        "CURRENT zoom of that later update, so a camera that moves back inside the deferral CANCELS the "
        "switch instead of replaying a stale one — and a settled camera re-feeds the same zoom with a "
        "later timestamp to flush it; time is caller-supplied: the module owns no clock (the package's "
        "no-clock no-entropy convention), and out-of-range zoom / non-finite or decreasing timestamps "
        "refuse with typed codes (refused updates change nothing). (3) IDENTITY (GEO-R12, the "
        "acceptance's core) — the controller never remaps, re-keys or renumbers anything: the "
        "tier-changed payload carries classes and tier names ONLY, and the pick path is untouched; the "
        "1,000-random-zoom property walk (seeded, seed logged) picks a fixed probe against the ACTIVE "
        "tier's geometry — four LOD tier worlds sharing the feature ids (6/12/24/40 vertices, world "
        "coarsest to city finest) — and 1,000 of 1,000 picks return the same stable province id "
        "P-000042, the walk spans all four zoom classes, the rate cap holds throughout, and every "
        "payload survives a JSON round-trip (plain data only, rule 5). (4) THE WIRING — the five "
        "zoom-family values (min/max/worldMaxExclusive/regionalMaxExclusive/provinceMaxExclusive) are "
        "read from the committed data/geo/map-config.json (WBS-008034) and injected as REQUIRED "
        "constructor options — the same discipline as the tile cache, the layer registry and the MapLibre "
        "adapter; the hysteresis arc (0.2) and the switch rate (4/second) are the ASM-GEO-06 proposals "
        "the task text carries, injected the same way (P28 re-tunes by re-injecting, never by editing "
        "this file); zero hard-coded tuning values in the module source (comment-stripped scan, "
        "P05-RV-14 R4). (5) THE HUB DISCIPLINE (WBS-008033 pattern) — onTierChange delivers in "
        "subscription order over a SNAPSHOT of the subscriber list: a handler unsubscribing mid-emit "
        "still receives the in-flight event, one subscribed mid-emit waits for the next, unsubscribe is "
        "idempotent, and every applied switch delivers EXACTLY ONE event to EACH current subscriber. "
        "(6) THE REFUSED-CACHE PATTERN — construction never throws; a misconfigured controller "
        "(non-ascending bands, negative or non-finite arc, non-integer or zero rate, out-of-domain "
        "initial zoom) refuses onZoom and getSnapshot with the typed RM-ZOOM-BAD-CONFIG while the event "
        "channel stays fully functional (subscriptions are not data — the only observability into the "
        "refusals); RM-ZOOM-BAD-ZOOM / RM-ZOOM-BAD-TIME / RM-ZOOM-BAD-HANDLER cover the input refusals. "
        "ACCEPTANCE (all four clauses, evidence-backed): 'switches tiers across 4 zoom classes with 0 "
        "gaps' — the full-domain 0.05-step sweeps in BOTH directions map every zoom in [0, 22] to "
        "exactly one class against independent oracles (the base bands upward; the hysteresis-extended "
        "bands downward), all four classes visited; 'the province ID returned for a fixed pick is "
        "identical across 1,000 random zoom changes' — 1,000/1,000 identical picks (seed logged); "
        "'hysteresis band of at least 0.2 zoom levels (proposed) at each boundary' — the dead band "
        "holds at all three boundaries (and a wider configured 0.5 arc widens the band — the mechanism "
        "honours the configured arc, not a magic constant); 'at most 4 tier switches per second "
        "(proposed)' — both the scripted oscillation and the random walk hold every 1,000 ms window at "
        "<= 4 applied switches with the deferral mechanics evidenced (deferred: true results, "
        "pendingSwitch snapshots, the later application, the cancellation). Determinism: two controllers "
        "fed the same 500-update seeded sequence emit identical event streams (JSON-equal)."
    ),
}

INDEPENDENT = {
    "WBS-008059": (
        "☑ P05-RV-14 PASS (R1..R4, the independent cross-check script scripts/p05w14_review.mjs over the "
        "package public entry with oracles re-derived from the spec table, not from the module or the "
        "test file): R1 the boundary/dead-band matrix re-derived by hand — below/at/edge/past = "
        "lower/upper/upper/lower at all three committed boundaries, and the up-switch fires at exactly "
        "the first zoom >= the boundary (a 0.001-step scan); R2 the identity property re-run with a "
        "FRESH seed (an independent FNV-1a + mulberry32 chain, not the test's deriveSeed label) through "
        "an INDEPENDENT hit-test (rectangle bounds over per-class tier fixtures, not the package pick()) "
        "— the probe resolves to P-000042 in 1,000/1,000 random zoom changes AND the package pick() "
        "agrees with the independent hit-test on every update (cross-implementation agreement "
        "1,000/1,000, the fresh walk spanning all four classes); R3 the rate cap under a 200-update "
        "adversarial oscillation (a desired switch every 50 ms) — the worst 1,000 ms window holds <= 4 "
        "applied switches, the cap actually engaged (deferrals counted) and the deferred switches kept "
        "coming after the windows freed (never dropped); R4 the wiring audit — the module source "
        "hard-codes none of the committed zoom values (22/5/8/11, comment-stripped scan) and takes every "
        "tuning value as a required option with no defaults, and the test reads the committed "
        "map-config.json at run time (no test-side duplicates of the five zoom-family values). "
        "In-session strict-review findings closed in-wave: the first type-check pass caught the "
        "PickOutcome union access without narrowing and the noUncheckedIndexedAccess hazard on the "
        "test's class tally (fixed with the 'kind'-in narrowing and a typed 4-tuple); the draft review "
        "caught a mis-argued BAD-TIME case (zoom NaN where nowMs NaN was meant) and an unguarded "
        "mid-emit re-subscribe in the hub-discipline case before either could ship; the hysteresis "
        "equality case (retreat to exactly boundary − 0.2 must NOT switch) was proven FP-safe by "
        "construction — the module and the test compute the identical expression x − 0.2 over the same "
        "doubles, so the strict-< comparison is deterministic on every engine."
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
        "TC-0449", "WBS-008059", "GEO", "P05", "UT,PT",
        "The zoom transition controller — tier switching with the hysteresis arc and the rate cap, "
        "province identity preserved across every zoom change (WBS-008059)",
        "unit/property: 12 tests — the construction base selection (the deterministic WBS-008020 "
        "selector at the construction camera, the initial snapshot fields); the full-domain 0.05-step "
        "sweeps in both directions against independent oracles (the base bands upward, the "
        "hysteresis-extended bands downward — 0 gaps, all four classes visited); the 0.2 dead band at "
        "each of the three committed boundaries (approach below does not switch, the boundary itself "
        "up-switches immediately, the retreat to exactly boundary − 0.2 holds, past the arc switches "
        "back) and a wider configured 0.5 arc honoured; the rate cap (4/second) with the full deferral "
        "semantics (deferred: true reported, pendingSwitch in the snapshot, the deferred switch applies "
        "at the next window-room update — timestamps 200/250/951 deferred then 1000 applied — and a "
        "moved-back camera cancels it with no replay); the multi-class jump as exactly one event "
        "(1→4 and 4→1); the 1,000-random-zoom identity walk (seeded, seed logged: the fixed pick "
        "returns P-000042 in 1,000/1,000 updates across four same-id LOD tier geometries of 6/12/24/40 "
        "vertices, the walk spans all four classes, the rate cap holds over the whole walk, every "
        "payload JSON round-trips); the hub discipline (subscription order, snapshot semantics — "
        "mid-emit unsubscribe still receives the in-flight event, mid-emit subscribe waits, idempotent "
        "unsubscribe); the typed refusals (RM-ZOOM-BAD-CONFIG for nine malformed configurations with "
        "the event channel still functional, RM-ZOOM-BAD-ZOOM, RM-ZOOM-BAD-TIME incl. the "
        "backwards-clock case, RM-ZOOM-BAD-HANDLER; refused updates change nothing); determinism (two "
        "controllers fed the same 500-update seeded sequence emit JSON-identical event streams)",
        "12 of 12 pass; the five zoom-family values read from the committed data/geo/map-config.json "
        "at run time (no test-side duplicates); the hysteresis arc (0.2) and the switch rate "
        "(4/second) are the ASM-GEO-06 proposals the task text carries, injected as required options",
        "Y", "PASS", "2026-01-01",
        "packages/render-map/tests/zoom-controller.test.ts",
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

CHG_041 = [
    "CHG-041",
    "2026-01-01",
    "v1.31",
    "Wave completion",
    "P05 wave 14 — the zoom transition controller (WBS-008059): the tier-switching state machine "
    "between the continuous camera zoom (0..22) and the four geometry tiers — the hysteresis arc "
    "(switch up immediately at the band's upper edge; switch down only more than 0.2 zoom levels "
    "below the lower edge, so the dead band [b−0.2, b) keeps the current tier and a camera hovering "
    "at a boundary cannot thrash the view), the switch-rate cap (at most 4 applied switches in any "
    "1,000 ms window; the excess DEFERRED never dropped — pendingSwitch in the snapshot, applied at "
    "the next window-room update recomputed from the current zoom, a moved-back camera cancels it, a "
    "settled camera re-feeds to flush it), tier-changed events with the full hub discipline "
    "(subscription order over a snapshot, idempotent unsubscribe, one event per switch per "
    "subscriber, plain-data payloads), and ZERO identity changes (GEO-R12: the payload carries "
    "classes/tier names only, the pick path untouched — the province id of a fixed pick is identical "
    "across 1,000 random zoom changes, 1,000/1,000, seeded and logged). Every tuning value injected "
    "as a required constructor option: the five zoom-family values from the committed "
    "data/geo/map-config.json (WBS-008034 wiring, zero hard-coded values in the source — audited), "
    "the arc (0.2) and the rate (4/second) as the ASM-GEO-06 proposals the task carries. The "
    "refused-cache pattern throughout: construction never throws; RM-ZOOM-BAD-CONFIG/-ZOOM/-TIME/"
    "-HANDLER with the event channel functional under misconfiguration. TC-0449 = 12 tests (the "
    "133rd fast-test file) incl. both full-domain sweep directions with independent oracles, the "
    "boundary dead-band matrix, the deferral/cancellation semantics, the identity walk and "
    "determinism. Independent review P05-RV-14 PASS (R1..R4: the hand-derived boundary matrix; the "
    "identity walk re-run with a fresh seed through an independent rectangle hit-test with "
    "1,000/1,000 cross-implementation agreement; the 200-update adversarial oscillation holding "
    "every window <= 4; the wiring audit). The session began with the SEVENTH working-tree loss: "
    "both repos fast-forwarded from the pushed tips, node_modules re-provisioned "
    "(pnpm --frozen-lockfile), the raster artifacts re-validated (ALL AUDITS PASS) and a full "
    "6-stage verify re-run green on the restored tree before any new work (evidence commit 428a1c1).",
    "WBS-008059",
    "P05/GEO: the zoom transition controller is in — the M03 map stack now has the tier-switching "
    "brain between the camera and the geometry; next per the plan: the province identity continuity "
    "test (WBS-008060 — the scripted zoom sweep over the 4 classes picking the same province at "
    "each level, 20/20 stable ids) and the pick-to-selection integration (WBS-008061); the final "
    "engine decision stays queued for the reference machine (ADR-0007). 2 remaining P03 tasks still "
    "need the Windows reference machine.",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_041):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-041 appended at row", last_ch + 1)

wb.save(PATH)
print("workbook saved")
