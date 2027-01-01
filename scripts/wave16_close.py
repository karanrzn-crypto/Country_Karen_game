#!/usr/bin/env python3
"""wave16_close.py — P05 wave 16 workbook flip: WBS-008064
-> COMPLETED & VERIFIED, TC-0451 registration in 10_TEST_CATALOG,
CHG-043 in 12_CHANGELOG, digest sync (wbs_all.json, tasks_by_system/GEO.json,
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
    "WBS-008064": (
        "TC-0451 green in repo suite (16 tests, packages/sim-data/geo/tests/schema-contract.test.ts) + "
        "src/schema.ts: the SIGNED-OFF SCHEMA CONTRACT (GEO_SCHEMA_CONTRACT, deep-frozen) that opens the GEO "
        "schema to other domains — every consolidated record type with a VALIDATOR status (the uniform "
        "validateGeoRecord gate + the underlying per-record validator: loader-errors.ts province/border, "
        "settlement.ts GEO.043) and a SERIALIZER status (the canonical committed GeoJSON form + its "
        "data/geo/manifest.json sha256/bytes pin + the strict all-or-nothing reader), plus the mutable-state "
        "serializer annex (serialize.ts territory-layers + id-mapping payloads, TC-0434). ACCEPTANCE: the "
        "contract lists the 3 record types with validator AND serializer status each; 3 of 3 types marked "
        "ready on BOTH axes; 0 open schema items. checkSchemaContract() is the machine check (exactly the 3 "
        "frozen kinds, every status 'ready', every row version equal to the frozen document's, non-empty "
        "locks/descriptors, zero open items) and is MUTATION-TESTED: a not-ready validator/serializer status "
        "(3 of 3 kinds each), a version drift, an open item, a missing record type, an empty lock list and a "
        "schemaVersion drift are each caught on the matching scope. The claims are LIVE: the uniform gate "
        "accepts one good record per kind stamping kind+frozen version and rejects one seeded bad record per "
        "kind with the typed GEO-SCHEMA-RECORD-INVALID; the three canonical .br forms exist on disk and their "
        "manifest pins (sha256+bytes) are re-read and matched. NO new behaviour: every claim references "
        "existing test-locked modules (TC-0431/TC-0428/TC-0412/TC-0423/TC-0420/TC-0424/TC-0434)."
    ),
}

INDEPENDENT = {
    "WBS-008064": (
        "☑ P05-RV-16 PASS (28 independent numeric passes, 0 failures; scripts/p05w16-review.py): R1 the "
        "contract census counted in a fresh node evaluation — exactly the 3 frozen kinds, 3/3 validator + 3/3 "
        "serializer statuses ready, 0 open items, sign-off fields present; R2 the version cross-check — every "
        "row version equals the frozen document's per kind, contract.schemaVersion equals GEO_SCHEMA_VERSION, "
        "the three record version constants integers >= 1; R3 the validator claims LIVE on FRESH seeds "
        "(different from the test file's) — 3/3 good records accepted with kind+version, 3/3 bad records (an "
        "open 3-position ring, a two-parent settlement, an empty countryKey border) rejected with the typed "
        "refusal; R4 the serializer pins recomputed in python — sha256+bytes of the three committed .br blobs "
        "all match the manifest; R5 the decompression round-trip — each .br's decompressed-text sha256 equals "
        "the pin of its plain .geojson (the canonical form IS the pinned form); R6 the checker's mutation "
        "sensitivity — pristine contract 0 violations, each of the 5 seeded corruptions caught on the right "
        "scope; R7 the TC-0451 suite green in a live run (16/16, 0 failures); R8 the registration header "
        "carries TC-0451/WBS-008064."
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
        "TC-0451", "WBS-008064", "GEO", "P05", "UT,DA",
        "The GEO schema contract sign-off lock — the 3 record types with validator + serializer status, "
        "3 of 3 ready, 0 open schema items, machine-checked and cross-verified against the reality it "
        "claims (WBS-008064)",
        "unit + data: the frozen GEO_SCHEMA_CONTRACT census (exactly the 3 kinds, both status axes, 0 open "
        "items, sign-off record, checkSchemaContract zero violations, row versions equal the frozen "
        "document's); the validator claims LIVE (the uniform gate accepts 1 good record per kind stamping "
        "kind+version, rejects 1 seeded bad record per kind); the serializer claims PINNED (the three "
        "canonical .br forms exist, the manifest carries sha256+bytes pins, the mutable annex ready with 2 "
        "payload families); the checker's mutation sensitivity (not-ready statuses on 3/3 kinds both axes, "
        "version drift, open item, missing record type, empty locks, schemaVersion drift — each caught)",
        "16 tests green: 3/3 kinds with validator+serializer rows; 3/3 ready on both axes; 0 open schema "
        "items; 3/3 good accepted + 3/3 bad rejected; 6/6 manifest pins present; all seeded corruptions "
        "caught",
        "Y", "PASS", "2027-01-02", "packages/sim-data/geo/tests/schema-contract.test.ts",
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

CHG_043 = [
    "CHG-043",
    "2027-01-02",
    "v1.33",
    "Wave completion",
    "P05 wave 16 — the schema contract sign-off anchor (WBS-008064): the deep-frozen GEO_SCHEMA_CONTRACT in "
    "packages/sim-data/geo/src/schema.ts opens the GEO schema to other domains — each of the 3 consolidated "
    "record types (province / settlement / border) with its VALIDATOR status (the uniform validateGeoRecord "
    "gate over the strict per-record validators) and its SERIALIZER status (the canonical committed GeoJSON "
    "form + manifest sha256/bytes pin + the all-or-nothing strict reader), the mutable-state serializer "
    "annex (serialize.ts payloads) and the open-items ledger — 3 of 3 ready on both axes, 0 open schema "
    "items. checkSchemaContract() machine-checks the acceptance and is mutation-tested (6 corruption "
    "families each caught on the matching scope). TC-0451 registered (16 tests). The anchor adds NO new "
    "behaviour — every contract claim references existing test-locked modules.",
    "WBS-008064",
    "P05/GEO: the schema anchor is closed and the schema contract is now open to the 13 dependent domain "
    "tasks. Next per the dependency graph: the query + map-event API contract anchor (WBS-008065, the "
    "pre-declared #api spec anchor), then the GEO module documentation (WBS-008063).",
    "Z.ai agent (autonomous, changeable)",
    "Applied",
]
for j, v in enumerate(CHG_043):
    ch.cell(row=last_ch + 1, column=j + 1, value=v)
print("CHG-043 appended at row", last_ch + 1)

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

WAVE_TASKS = ["WBS-008064"]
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
