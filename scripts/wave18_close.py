#!/usr/bin/env python3
"""wave18_close.py — P05 wave 18 workbook flip: WBS-008063 (the GEO module
documentation: docs/modules/geo-sim-data.md + docs/modules/geo-render-map.md)
-> COMPLETED & VERIFIED, CHG-045 in 12_CHANGELOG, digest sync (wbs_all.json,
tasks_by_system/GEO.json, workbook_sheets.json). A DOC task: no TC row
(the WBS-036031 precedent — the verification is [DOC,RV] with the completed
checklist)."""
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
    "WBS-008063": (
        "docs/modules/geo-sim-data.md + docs/modules/geo-render-map.md: the two GEO module "
        "documentation pages, each with the five required sections — purpose, the COMPLETE public "
        "API list, data file formats, validator/build commands and the completed standard "
        "checklist. The API census was derived mechanically from the anchors "
        "(packages/sim-data/geo/src/index.ts, packages/render-map/src/index.ts): @farmandeh/geo "
        "113 public values + 197 public types = 310 public names across 24 modules; "
        "@farmandeh/render-map 7 public values + 84 public types = 91 public names across 6 "
        "modules — 0 public functions missing (the acceptance; the wave-18 review re-derives the "
        "census with TWO independent methods: a live node import for the runtime values and a "
        "line-based JS scanner for the types — 113/113 + 7/7 values and 197/197 + 84/84 types "
        "present). File formats: the manifest pin set (farmandeh/geo-manifest@1), the four "
        "canonical GeoJSON vector forms (.br), the raster tile grids (GEL1/GCL1 20-byte header + "
        "deflate-6 body, 1,433 tiles each), the decision/config tables, the nine validation "
        "reports and the SAV-shape payload versions — every claimed versioned type discriminator "
        "verified string-equal against the committed data files in review. Commands: the 6-stage "
        "verify chain, the three deterministic builds (data/tiers/rasters), the raster audit "
        "relock, the independent sample-reference generator, the geotools diagnostics member, "
        "the zoom-identity sweep driver, the base-map session driver and the ADR-0007 "
        "world-gates spike — all 10 documented command paths exist with matching usage lines. "
        "ACCEPTANCE: both module pages have the sections for purpose, API list, file formats and "
        "commands; 0 public functions missing from the API list; the checklists complete (6 "
        "checked items per page, 0 open markers)."
    ),
}

INDEPENDENT = {
    "WBS-008063": (
        "☑ P05-RV-18 PASS (32 independent numeric passes, 0 failures; scripts/p05w18-review.py): "
        "R1 both pages exist non-trivial (19,409 / 10,620 bytes) with the five required sections "
        "each and the WBS-008063 scope anchor in the header quote; R2 the RUNTIME value census — "
        "node imports both anchors and enumerates the ACTUAL runtime exports (113 + 7), every "
        "value name backticked in its page (0 missing — the acceptance); R3 the independent TYPE "
        "census with a different implementation than the generator (a line-based JS scanner): "
        "197 + 84 types, every name present, and each page's declared census total (310 / 91) "
        "equals the measured; R4 the checklists complete (6 checked items per page, 0 open "
        "markers, 0 leftover placeholders); R5 the docs link checker green in a fresh run (110 "
        "files, 243 internal references, 0 broken) with the spec + companion cross-references "
        "resolving; R6 file-format honesty — all 13 claimed versioned type discriminators read "
        "back from the committed files string-equal (ONE in-review finding: the first draft "
        "abbreviated the six validation-report discriminators with a wildcard — fixed to spell "
        "all six out) and the raster header claims verified against the raster-records.ts "
        "constants; R7 command honesty — all 10 documented command paths on disk with matching "
        "usage lines; R8 the design-rationale boundary — both pages declare the frozen design "
        "source (docs/spec/GEO.md) and carry no spec-style Rules section."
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

# (a DOC task: no TC row — the WBS-036031 precedent; verification is [DOC,RV])

# ---------------------------------------------------------------- changelog --
ch = wb["12_CHANGELOG"]
last_ch = max(r[0].row for r in ch.iter_rows(min_row=2) if r[0].value)

CHG_045 = [
    "CHG-045",
    "2027-01-02",
    "v1.35",
    "Wave completion",
    "P05 wave 18 — the GEO module documentation (WBS-008063): two module documentation pages "
    "(docs/modules/geo-sim-data.md for @farmandeh/geo and docs/modules/geo-render-map.md for "
    "@farmandeh/render-map), each with the purpose, the COMPLETE mechanically-derived public API "
    "list (310 public names / 24 modules and 91 public names / 6 modules — 0 public functions "
    "missing, the acceptance, double-checked by a live node runtime census and an independent "
    "type scanner), the data file formats (every versioned type discriminator verified "
    "string-equal against the committed files) and the validator/build commands (all 10 paths "
    "verified on disk) with the completed standard checklist. Design rationale stays in "
    "docs/spec/GEO.md; a DOC task registers no TC row (the WBS-036031 precedent).",
    "WBS-008063",
    "P05/GEO: the module documentation is closed. Next per the dependency graph: the GEO system "
    "test verification (WBS-008066); the pick-to-selection integration (WBS-008061) stays gated "
    "on the UIX chain (WBS-038068).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_045):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-045 appended at row", last_ch + 1)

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

WAVE_TASKS = ["WBS-008063"]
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
