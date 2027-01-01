#!/usr/bin/env python3
"""wave19_close.py — P05 wave 19 workbook flip: WBS-038039/038043/038061/038062
-> COMPLETED & VERIFIED, TC-0453..TC-0456 registrations in 10_TEST_CATALOG,
CHG-046 in 12_CHANGELOG, digest sync (wbs_all.json, tasks_by_system/UIX.json,
workbook_sheets.json)."""
import json

from openpyxl import load_workbook

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
WBS_ALL = "/home/z/my-project/game-v2/docs/plan/wbs_all.json"
UIX_DIGEST = "/home/z/my-project/game-v2/docs/plan/tasks_by_system/UIX.json"
SHEETS_DIGEST = "/home/z/my-project/game-v2/docs/plan/workbook_sheets.json"

wb = load_workbook(WB, data_only=False)


def header_cols(ws):
    for row in ws.iter_rows(min_row=1, max_row=6):
        if any(isinstance(c.value, str) and str(c.value).startswith("WBS ID") for c in row):
            return {str(c.value).split()[0]: c.column for c in row if c.value}
    raise RuntimeError("header not found in " + ws.title)


ws = wb["02_WBS_MASTER"]
cols = header_cols(ws)

EVIDENCE = {
    "WBS-038039": (
        "TC-0456 green in the repo suite (the 10-case pure-model lock packages/ui/tests/shell-layout.test.ts "
        "+ the 8-case session-artifact lock packages/ui/tests/shell-session-lock.test.ts) + the browser session "
        "evidence (packages/ui/tests/shell-session.e2e.ts driving the REAL React 19 shell component "
        "packages/ui/src/shell/Shell.tsx over the pure layout model packages/ui/src/shell/layout.ts with the "
        "loaded English catalogue, in headless Chromium at BOTH required sizes; artifact "
        "packages/ui/tests/artifacts/shell-session/ with the 8-check report + 2 full-viewport screenshots). "
        "ACCEPTANCE: the shell renders EXACTLY the 5 top-level regions (map canvas, top bar, time bar, left "
        "dock, right dock) at 1280x720 and 1920x1080 with 0 overlapping region pairs (DOM-measured pairwise); "
        "the map region holds 71.32% / 80.37% of the window area in the default layout (>= 70% proposed — the "
        "documented arithmetic 1040x632/921600 and 1680x992/2073600 with the slim 120px default docks); every "
        "region's DOM box equals the pure model's logical box 5/5 at both sizes (the CSS logical-property "
        "lock: inset-inline-start/inset-block-start/inline-size/block-size); the extras: the REAL collapse "
        "control path (the dock shrinks to its 44px rail, 0 overlaps, the map share only grows to 76.53%) and "
        "the RTL mirroring row (direction=rtl swaps the docks to the opposite edges while the map box stays "
        "byte-identical — UIX#I18n rules 1+7); 0 engine errors over the whole session. Screen content and "
        "domain panels are NOT included (the slots render the owning waves' content)."
    ),
    "WBS-038043": (
        "TC-0453 green in the repo suite (11 cases, packages/ui/tests/view-model.test.ts). "
        "packages/ui/src/state/viewModel.ts: the vanilla Zustand store fed by sequenced snapshot/delta "
        "envelopes — the UI-side mirror of the KRN#hash-and-views message contract (never imported from "
        "sim-core; the messages cross the Worker boundary as structured clones): the EXACTLY-4 ASM-KRN-07 "
        "delta operations (init/upsert/patch/remove), rows in ascending stable-id order with point-lookup "
        "maps (LINT-DET-ORDER discipline), deep-frozen stored views, atomic per-message application (a "
        "refusal leaves the state byte-identical), the version handshake (VIEW_MESSAGE_VERSION=1), the "
        "sequence checks (a stale replay refuses; a delta gap refuses AND flags needsResync per the "
        "UIX#Data-flow resync rule; a delta before any snapshot is the typed UIX-VM-NO-SNAPSHOT refusal), "
        "9 typed refusal codes (UIX-VM-*), and the store NEVER mutates an input message. ACCEPTANCE: "
        "snapshot + 1000 random deltas reproduce the reference state with 0 differences in 100 seeded runs "
        "(the reference is an INDEPENDENT reducer — plain object-of-objects, no sorted ids, no "
        "copy-on-write — compared field-by-field after EVERY one of the 100,000 deltas); an out-of-order "
        "delta is rejected in 100% of cases (seeded shuffles: replays and gaps, the code asserted by name). "
        "The React selector subscriptions are WBS-038044 (the module stays vanilla/DOM-free by design)."
    ),
    "WBS-038061": (
        "TC-0454 green in the repo suite (packages/ui/tests/format.test.ts: the frozen 120-row reference "
        "table — EXACTLY 40 number + 28 unit + 30 date + 22 GAU cases, 120 of 120 exact strings — plus the "
        "refusal and determinism locks) + the LINT-UIX-RAW-NUMBER rule (eslint-rules/no-raw-number-rendering.mjs, "
        "wired in eslint.config.js over the ui tsx sources, asserted by scripts/test-lint-rules.mjs: the "
        "violation fixture fires 4 raw-number renderings, the approved patterns 0). "
        "packages/ui/src/format/index.ts: fmtNumber (the EN grouping 1,234.56 over the spec-exact toFixed — "
        "engine-independent), fmtUnit (the frozen 7-symbol SI set t/MWh/Mm³/km/km²/persons/days), fmtDate "
        "(the proleptic-Gregorian YYYY-MM-DD base with full calendar validation in the 1800-2300 scenario "
        "range, leap-year aware), fmtGau + gauEquivalenceLabel (the FIXED 'GAU (≈ USD <start year>)' "
        "equivalence label that never rescales during a campaign, AUTO-021) — every rejection a typed "
        "UIX-FMT-* refusal (non-finite values NEVER format: the caller renders the '—' unknown placeholder "
        "per UIX#Uncertainty). ACCEPTANCE: 120 of 120 reference cases exact, including GAU labels; lint "
        "finds 0 raw number renderings in components (the product Shell.tsx lints clean under the rule)."
    ),
    "WBS-038062": (
        "TC-0455 green in the repo suite (10 cases, packages/ui/tests/i18n-catalog.test.ts). "
        "packages/ui/src/i18n/catalog.ts: the catalogue loader (structural validation — every key matches "
        "the <domain>.<screen>.<element>[.<state>] naming pattern, every value a non-empty string, loading "
        "ATOMIC: one bad key refuses the whole catalogue), the frozen English base EN_CATALOG (20 keys: the "
        "shell's whole label surface of this wave, restructured to the spec-exact 3-4 segment names), and "
        "the completeness check against the base (missing keys fail; extra keys reported for information — "
        "forward-compatible additions). ACCEPTANCE: the completeness check reports 0 missing English keys "
        "(the loaded base against itself, with the canonical ascending key order and the frozen shallow "
        "copy); a seeded missing key fails the check in 20 of 20 trials (each trial removes a different "
        "seeded key; the report names exactly that key, ok=false). Locale selection stays with the i18n "
        "runtime (WBS-038063); translated content lands with the locale tasks."
    ),
}

INDEPENDENT = {
    "WBS-038039": (
        "☑ P05-RV-19 PASS (R4/R5/R6 of scripts/p05w19-review.py, independent numeric passes): R4 the shell "
        "geometry recomputed INDEPENDENTLY in python — the 5 boxes at both sizes with 0 overlaps and the "
        "map share 71.33%/80.38% (>= 70%), and the committed artifact's DOM numbers equal the python "
        "geometry 10/10 boxes; both screenshots re-verified in python (PNG magic + IHDR dimensions equal "
        "to the viewport + sha256 recomputed and matched); the RTL row re-derived (docks at the opposite "
        "edges, the map box identical). R5 the suite census counted from the sources (10 + 8 cases) and "
        "the five ui suites green in a LIVE run (44/44). R6 the lint rule LIVE: the product Shell.tsx "
        "source carries 0 raw-number renderings under the new rule."
    ),
    "WBS-038043": (
        "☑ P05-RV-19 PASS (R1 of scripts/p05w19-review.py): the store exercised LIVE in node on FRESH "
        "seeds (a different seed base than the suite's) — the seeded property run of 20 runs x 300 deltas "
        "against an inline independent reference applier with 0 differences over every delta; the "
        "out-of-order + foreign-version rejections 4/4 with the refusal codes asserted by name "
        "(UIX-VM-SEQ-STALE x2, UIX-VM-SEQ-GAP, UIX-VM-VERSION)."
    ),
    "WBS-038061": (
        "☑ P05-RV-19 PASS (R2/R6 of scripts/p05w19-review.py): the formatters against INDEPENDENT oracles "
        "— 45 fresh binary-exact number cases agree with a python-side EN grouping oracle 45/45; 10 fresh "
        "dates agree with python's own proleptic-Gregorian calendar 10/10; the fresh GAU labels all carry "
        "the fixed equivalence shape (regex-checked); the refusal codes by name (NaN, year range, "
        "impossible date, unknown unit); R6 the lint rule fires >= 4 on the violation fixture and 0 on "
        "the approved patterns, re-run LIVE with --format json."
    ),
    "WBS-038062": (
        "☑ P05-RV-19 PASS (R3 of scripts/p05w19-review.py): the EN base keys all match the naming pattern "
        "under a python regex (independent of the TS checker); the LIVE checkCatalogCompleteness catches "
        "a seeded missing key 20/20 (each trial a different key, the report names exactly it); the "
        "loader's atomicity re-proven on a seeded bad key."
    ),
}

# ---------------------------------------------------------------- flip rows --
flipped = 0
for row in ws.iter_rows(min_row=2, max_row=ws.max_row):
    wbs = row[0].value
    if wbs in EVIDENCE:
        current = row[cols["Status"] - 1].value
        assert current is not None and "COMPLETED" not in str(current), f"{wbs} already flipped: {current}"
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
        "TC-0453", "WBS-038043", "UIX", "P05", "UT,PT",
        "The Zustand view-model stores fed by read-only Worker snapshots/deltas with sequence checks "
        "(WBS-038043)",
        "unit+property: 11 cases at packages/ui/tests/view-model.test.ts — the acceptance property "
        "(snapshot + 1000 random deltas x 100 seeded runs reproduce the reference state with 0 "
        "differences, the reference an INDEPENDENT reducer compared field-by-field after EVERY delta), "
        "the out-of-order rejection (replays + gaps across seeded shuffles, 100% rejected, codes by "
        "name), the resync rule (a gap flags needsResync; a fresh snapshot clears it), the "
        "no-delta-before-snapshot rule, the version handshake, atomicity of refused messages, the "
        "frozen-input rule, the frozen stored views, the 9 typed UIX-VM-* refusal codes, NaN round-trips",
        "11 of 11 cases pass; 100,000 deltas with 0 differences; 100% out-of-order rejection",
        "Y", "PASS", "2027-01-02", "packages/ui/tests/view-model.test.ts",
    ],
    [
        "TC-0454", "WBS-038061", "UIX", "P05", "UT,PT",
        "The consistent number/unit/date/GAU formatters + the raw-number lint rule (WBS-038061)",
        "unit: the frozen 120-row reference table (EXACTLY 40 number + 28 unit + 30 date + 22 GAU cases, "
        "120 of 120 exact strings) + the non-finite and argument refusal locks (codes by name) + the "
        "frozen 7-symbol unit set + the 1000-repeat determinism lock (no host-locale leakage); the lint "
        "half: the LINT-UIX-RAW-NUMBER rule over the ui tsx sources (the violation fixture fires 4, the "
        "approved patterns 0, the product Shell.tsx clean)",
        "120 of 120 reference cases exact; every refusal typed; 0 raw number renderings in components",
        "Y", "PASS", "2027-01-02", "packages/ui/tests/format.test.ts",
    ],
    [
        "TC-0455", "WBS-038062", "UIX", "P05", "UT",
        "The externalized string catalogue with the English base and the key completeness check "
        "(WBS-038062)",
        "unit: 10 cases — the base complete against itself (0 missing), the seeded missing key fails "
        "20/20 (each trial a different key, the report names exactly it), extra keys informational, the "
        "key naming pattern (9 bad keys refused), non-string/empty values refused, atomic loading, the "
        "frozen canonical order, resolveString hit/miss, the pattern helper agreement, the shell label "
        "surface present",
        "10 of 10 cases pass; 0 missing English keys; 20/20 seeded missing keys caught",
        "Y", "PASS", "2027-01-02", "packages/ui/tests/i18n-catalog.test.ts",
    ],
    [
        "TC-0456", "WBS-038039", "UIX", "P05", "UT,SS",
        "The top-level 5-region shell: the pure layout model + the browser session artifact lock "
        "(WBS-038039)",
        "unit (10 cases, shell-layout.test.ts): the exact boxes at both sizes, the 0-overlap and "
        "full-partition invariants, the >= 70% map dominance arithmetic, the collapse variants, the "
        "min-window and bad-state refusals, the tuning constants; session (8 cases, "
        "shell-session-lock.test.ts): the committed artifact re-verified — the 5-region census at both "
        "sizes, 0 overlaps, the map share arithmetic, the DOM boxes equal the model RECOMPUTED through "
        "computeShellLayout, the 2 screenshots (PNG magic + IHDR = viewport + sha256 recomputed), the "
        "collapse and RTL rows, the catalogue labels rendered per region",
        "18 of 18 cases pass (10 model + 8 session); the artifact's 8 checks all PASS",
        "Y", "PASS", "2027-01-02",
        "packages/ui/tests/shell-layout.test.ts + packages/ui/tests/shell-session-lock.test.ts",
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

CHG_046 = [
    "CHG-046",
    "2027-01-02",
    "v1.36",
    "Wave completion",
    "P05 wave 19 — the UIX chain opening: four P0 tasks. WBS-038043 the Zustand view-model stores "
    "(snapshot/delta envelopes with sequence checks, atomic typed-refusal application, the acceptance "
    "property 100x1000 deltas 0 differences); WBS-038061 the consistent formatters (the 120-row frozen "
    "reference table + the LINT-UIX-RAW-NUMBER rule); WBS-038062 the string catalogue (the English base "
    "restructured to the spec-exact key names + the completeness check); WBS-038039 the top-level shell "
    "(the React 19 five-region component over the pure logical-coordinate layout model, the browser "
    "session evidence with screenshots at both required sizes). Infrastructure amendments: the "
    "@types/react 19.2.18 + @types/react-dom 19.2.7 exact-pinned type companions (the @types/node "
    "precedent, enabled ONLY in the ui + desktop tsconfigs), the .tsx parse/coverage/boundary extension, "
    "and the 44th test file joins the fast-test suite.",
    "WBS-038039, WBS-038043, WBS-038061, WBS-038062",
    "P05/UIX: the shell skeleton, the view-model subscription base, the formatting path and the i18n "
    "base are in place — 8 downstream UIX tasks unblock (038040/038041/038042/038049/038044/038045/038055/"
    "038060 among them) and the chain to the UI API freeze (WBS-038068) is open. Next per the dependency "
    "graph: the panel docking/resize/persistence (WBS-038040) and the navigation router (WBS-038041).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_046):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-046 appended at row", last_ch + 1)

wb.save(WB)
print("workbook saved")

# ---------------------------------------------------------------- digests --
wb2 = load_workbook(WB, read_only=True, data_only=False)
wsr = wb2["02_WBS_MASTER"]
rows = list(wsr.iter_rows(values_only=True))
hdr = [str(h or "").split("\n")[0].strip() for h in rows[0]]
idx = {h: i for i, h in enumerate(hdr) if h}
truth = {}
for r in rows[1:]:
    if r and r[0] and str(r[0]).startswith("WBS-"):
        truth[str(r[0])] = {
            "Status": r[idx["Status"]],
            "Done": r[idx["Done"]],
            "Evidence": str(r[idx["Evidence (yours)"]] or ""),
            "Independent": str(r[idx["Independent review"]] or ""),
        }

WAVE_TASKS = ["WBS-038039", "WBS-038043", "WBS-038061", "WBS-038062"]
for path in (WBS_ALL, UIX_DIGEST):
    with open(path, encoding="utf-8") as f:
        tasks = json.load(f)
    patched = 0
    for t in tasks:
        w = truth.get(t.get("WBS"))
        if w is None:
            continue
        t["Status"] = w["Status"]
        t["Done"] = w["Done"]
        t["Evidence"] = w["Evidence"]
        t["Independent"] = w["Independent"]
        if t.get("WBS") in WAVE_TASKS:
            patched += 1
    with open(path, "w", encoding="utf-8") as f:
        json.dump(tasks, f, ensure_ascii=False, indent=1)
    done = sum(1 for t in tasks if t["Status"] == "☑ COMPLETED & VERIFIED")
    print(f"digest {path.split('/')[-1]}: {patched} wave tasks patched; completed now {done}/{len(tasks)}")


def cell_str(c):
    return "" if c is None else str(c)


registers = {}
for name in wb2.sheetnames:
    if name in ("02_WBS_MASTER",):
        continue
    registers[name] = [
        [cell_str(c) for c in row] for row in wb2[name].iter_rows(values_only=True)
    ]
with open(SHEETS_DIGEST, "w", encoding="utf-8") as f:
    json.dump(registers, f, ensure_ascii=False, indent=1)
print("workbook_sheets.json regenerated")

# ---- the final dashboard census ----
with open(WBS_ALL, encoding="utf-8") as f:
    tasks = json.load(f)
done = sum(1 for t in tasks if t["Status"] == "☑ COMPLETED & VERIFIED")
p05 = sum(1 for t in tasks if t["Phase"] == "P05" and t["Status"] == "☑ COMPLETED & VERIFIED")
uix = sum(1 for t in tasks if t["System"] == "UIX" and t["Status"] == "☑ COMPLETED & VERIFIED")
geo = sum(1 for t in tasks if t["System"] == "GEO" and t["Status"] == "☑ COMPLETED & VERIFIED")
print(f"DASHBOARD: {done}/{len(tasks)} ({100*done/len(tasks):.1f}%), P05: {p05}/94, UIX: {uix}/126, GEO: {geo}/77")
