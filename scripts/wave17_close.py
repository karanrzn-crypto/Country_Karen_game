#!/usr/bin/env python3
"""wave17_close.py — P05 wave 17 workbook flip: WBS-008065
-> COMPLETED & VERIFIED, TC-0452 registration in 10_TEST_CATALOG,
CHG-044 in 12_CHANGELOG, digest sync (wbs_all.json, tasks_by_system/GEO.json,
workbook_sheets.json)."""
import json

from openpyxl import load_workbook

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
WBS_ALL = "/home/z/my-project/game-v2/docs/plan/wbs_all.json"
GEO_DIGEST = "/home/z/my-project/game-v2/docs/plan/tasks_by_system/GEO.json"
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
    "WBS-008065": (
        "TC-0452 green in repo suite (EXACTLY 30 numbered cases — 5 per acceptance entry — "
        "apps/desktop/tests/geo-api-contract.test.ts, the composition edge where the geo queries and the "
        "render-map event hub legitimately meet) + the #api spec anchor (docs/spec/GEO.md ### API, the "
        "pre-declared future anchor) + packages/sim-data/geo/src/api.ts: the machine-readable publication "
        "record GEO_QUERY_API_ENTRIES (deep-frozen, 8 entries) with every entry's fully-typed signature and "
        "home module, GEO_QUERY_API_VERSION=1 riding the package stamp, checkQueryApiEntries() as the "
        "machine check (>= 6 entries, 0 untyped, unique names — mutation-tested) and provinceById as the ONE "
        "thin lookup the acceptance names first (pure find over validated records; a miss answers "
        "record: null; an out-of-domain id is the typed GEO-API-ID-INVALID refusal). ACCEPTANCE: the API "
        "lists 8 typed entries (>= 6) — province by ID, containing province, bbox intersection, neighbours, "
        "hop distance, hop path, raster sampling, the map/selection events — with 0 untyped entries; the 30 "
        "contract cases pass 30 of 30: each entry's case 1 locks the publication (in the frozen list, typed: "
        "true, home module) and cases 2-5 lock the behavioural contract (purity, ascending canonical order, "
        "typed refusals, null-as-answer semantics, JSON-round-trip payloads, snapshot delivery) over hermetic "
        "seeded fixtures and the committed raster manifests. The anchor adds NO new behaviour beyond the "
        "thin provinceById lookup — every other entry already existed in its owning test-locked module."
    ),
}

INDEPENDENT = {
    "WBS-008065": (
        "☑ P05-RV-17 PASS (32 independent numeric passes, 0 failures; scripts/p05w17-review.py): R1 the "
        "publication record counted in a fresh node evaluation — 8 entries (>= 6), 0 untyped, unique names, "
        "version 1, the checker clean on the pristine list and mutation-sensitive (a seeded untyped entry "
        "and a short list both caught); R3 provinceById liveness on FRESH seeds — found / miss-null / typed "
        "bad-id refusal / purity; R4 all 5 home modules exist on disk and export the named entry points "
        "(node typeof checks); R2 the #api spec section parsed independently — the WBS-008065/#api anchor "
        "present, >= 6 numbered table rows, the 5 contract rules (GEO-R12 / CS-09 / purity / canonical order "
        "/ the composition-edge rule), the machine record + checker named, the 30-case lock referenced; R5 "
        "the suite census — exactly 30 numbered it() cases, 1..30 without gaps, 6 entry groups of exactly 5; "
        "R6 the TC-0452 suite green in a live run (30/30, 0 failures); R7 the registration header; R8 the "
        "doc/code cross-check — the spec table's 8 rows equal the frozen list's count, every frozen entry "
        "name and all 8 entry-point functions appear in the spec section."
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
assert flipped == 1, "expected to flip exactly 1 row"

# ------------------------------------------------------------ test catalog --
tc = wb["10_TEST_CATALOG"]
last_row = max(r[0].row for r in tc.iter_rows(min_row=2) if r[0].value)

TC_ROWS = [
    [
        "TC-0452", "WBS-008065", "GEO", "P05", "IT,UT,DA",
        "The GEO query + map-event API contract — the published #api entries locked at the composition "
        "edge: province by ID, containing province, neighbours, hop distance, sampling and the selection "
        "event (WBS-008065)",
        "integration: EXACTLY 30 numbered cases (5 per acceptance entry) at apps/desktop/tests where "
        "@farmandeh/geo and @farmandeh/render-map legitimately meet — case 1 of every entry locks the "
        "PUBLICATION (the frozen GEO_QUERY_API_ENTRIES row, typed: true, home module, the whole list "
        "passing checkQueryApiEntries with >= 6 entries and 0 untyped); cases 2-5 lock the BEHAVIOURAL "
        "contract: provinceById (found / miss-null / typed bad-id / purity / caller-owned record), "
        "queryProvinceAt (inside / sea-null / even-odd holes / out-of-domain typed refusal), neighboursOf "
        "(ascending list / unknown + non-uint32 refusals / island empty / order normalisation), hopDistance "
        "(self 0 / adjacent 1 / chain 3 / unreachable null / unknown refusal), raster sampling (point shape "
        "with explicit unknowns / the independent 5-degree tile-id mapping / out-of-grid refusal / the "
        "3600-cell aggregate with shares summing to 1), the selection event (exactly one delivery per "
        "subscriber in order / JSON-round-trip payload / empty-id typed refusal with zero deliveries / the "
        "mid-emit unsubscribe snapshot rule)",
        "30 of 30 cases pass; the entry list passes the machine check (8 entries, 0 untyped); every typed "
        "refusal code asserted by name; every deterministic-order claim asserted structurally",
        "Y", "PASS", "2027-01-02", "apps/desktop/tests/geo-api-contract.test.ts",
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

CHG_044 = [
    "CHG-044",
    "2027-01-02",
    "v1.34",
    "Wave completion",
    "P05 wave 17 — the query + map-event API contract anchor (WBS-008065): the pre-declared #api spec "
    "anchor lands in docs/spec/GEO.md (### API) with 8 typed entries (province by ID, containing province, "
    "bbox intersection, neighbours, hop distance, hop path, raster sampling, the map/selection events — 0 "
    "untyped) plus the 5 contract rules; the machine-readable publication record GEO_QUERY_API_ENTRIES "
    "(frozen, packages/sim-data/geo/src/api.ts) with checkQueryApiEntries as the machine check and the one "
    "thin provinceById lookup (pure, typed refusals, miss-as-answer); TC-0452 registered — EXACTLY 30 "
    "numbered contract cases at the composition edge (apps/desktop/tests) where the geo queries and the "
    "render-map event hub meet, 5 cases per acceptance entry. The anchor adds no new behaviour beyond the "
    "thin lookup — every other entry already existed in its owning test-locked module.",
    "WBS-008065",
    "P05/GEO: the API anchor is closed and the query/event contract is open to the 24 dependent domain "
    "tasks. Next per the dependency graph: the GEO module documentation (WBS-008063), then the GEO system "
    "test verification (WBS-008066); the pick-to-selection integration (WBS-008061) stays gated on the UIX "
    "chain (WBS-038068).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_044):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-044 appended at row", last_ch + 1)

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

WAVE_TASKS = ["WBS-008065"]
for path in (WBS_ALL, GEO_DIGEST):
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
geo = sum(1 for t in tasks if t["System"] == "GEO" and t["Status"] == "☑ COMPLETED & VERIFIED")
print(f"DASHBOARD: {done}/{len(tasks)} ({100*done/len(tasks):.1f}%), P05: {p05}/94, GEO: {geo}/77")
