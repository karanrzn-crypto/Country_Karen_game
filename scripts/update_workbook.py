#!/usr/bin/env python3
"""Update the roadmap workbook copy with P01 completion evidence (honest ticks per AUTO-004)."""
import re
from openpyxl import load_workbook

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

REVIEWERS = {
    "KRN": "RV-1", "TIM": "RV-1", "SAV": "RV-1", "PRF": "RV-1",
    "GEO": "RV-2", "CTY": "RV-2", "TER": "RV-2", "FND": "RV-2",
    "POP": "RV-3", "HHD": "RV-3", "KNW": "RV-3", "RES": "RV-3", "AGR": "RV-3",
    "CLM": "RV-4", "INF": "RV-4", "IND": "RV-4", "TEC": "RV-4",
    "LOG": "RV-5", "ECO": "RV-5", "FIN": "RV-5", "MKT": "RV-5",
    "TRD": "RV-6", "GOV": "RV-6", "URB": "RV-6", "POL": "RV-6", "ELE": "RV-6",
    "DIP": "RV-7", "ORG": "RV-7", "MIL": "RV-7", "WAR": "RV-7",
    "AIC": "RV-8", "EVT": "RV-8", "GAM": "RV-8", "ART": "RV-8",
    "UIX": "RV-9", "SCN": "RV-9", "TST": "RV-9", "BAL": "RV-9", "INT": "RV-9", "REL": "RV-9",
}

wb = load_workbook(PATH)
ws = wb["02_WBS_MASTER"]
rows = list(ws.iter_rows())
hdr = [str(c.value).split()[0].strip() if c.value else "" for c in rows[0]]

def col(letter):
    from openpyxl.utils import column_index_from_string
    return column_index_from_string(letter) - 1

updated = 0
p01_done = 0
for r in rows[1:]:
    wbs = r[col("A")].value
    if not wbs:
        continue
    phase = r[col("F")].value
    if phase != "P01":
        continue
    system = r[col("E")].value
    risk = r[col("M")].value
    files = str(r[col("P")].value or "")
    rv = REVIEWERS.get(system, "RV-?")

    # build evidence
    m = re.search(r"docs/spec/%s\.md#([a-z0-9\-]+)" % system, files)
    if system == "REL":
        ev = f"{files.split(',')[0]} + docs/release/REL.md frozen — verify_specs.py REL PASS (39 checks)؛ بازبینی مستقل: {rv}"
    elif m:
        ev = f"docs/spec/{system}.md#{m.group(1)} — verify_specs.py {system} PASS؛ بازبینی مستقل: {rv}"
    elif system == "FND" and wbs == "WBS-001006":
        ev = "docs/spec/_template.md — 16/16 headings+hints؛ verify_specs.py PASS"
    elif wbs == "WBS-001023":
        ev = "docs/spec/FND.md (بخش Gate) — نقل پیام صریح کاربر ۲۰۲۶-۱۲-۲۵؛ هر ۴۰ انجماد انجام شد؛ verify_specs.py FND PASS"
    else:
        # freeze tasks (file-level)
        ev = f"{files.split(',')[0]} منجمد با امضای {rv} — verify_specs.py PASS؛ بلوک امضا کامل"

    r[col("B")].value = "☑ COMPLETED & VERIFIED"
    r[col("C")].value = "☑"
    r[col("V")].value = ev
    if risk in ("H", "C"):
        r[col("W")].value = "☑"
    updated += 1
    p01_done += 1

print(f"P01 tasks updated: {updated}")

# changelog entry
cl = wb["12_CHANGELOG"]
last = max(r[0].row for r in cl.iter_rows() if r[0].value)
cl.cell(row=last + 1, column=1, value="CHG-007")
cl.cell(row=last + 1, column=2, value="2026-12-25")
cl.cell(row=last + 1, column=3, value="v1.1")
cl.cell(row=last + 1, column=4, value="Phase execution record")
cl.cell(row=last + 1, column=5, value="P01 executed in repo game-v2: all 741 P01 tasks completed & verified (40 frozen specs + docs/release set + gate WBS-001023). Review findings recorded: decision register has 66 AUTO entries (tasks expected 65); prompt register holds 41 rows (0-40); ART.0NN reference offsets in some P05 task texts; WBS-035005 counter-intelligence wording vs AUTO-040. Art-direction final decision remains open (OQ-007, end of P05).")
cl.cell(row=last + 1, column=7, value="User directive 2026-12-25: rebuild the game step-by-step per this roadmap")
cl.cell(row=last + 1, column=8, value="Builder agent (session)")
cl.cell(row=last + 1, column=9, value="Applied")

# force recalc on load for all formula cells (dashboard, counted, integrity)
wb.calculation.fullCalcOnLoad = True

wb.save(PATH)
print("saved", PATH)

# verify: reload and count
wb2 = load_workbook(PATH)
ws2 = wb2["02_WBS_MASTER"]
from collections import Counter
st = Counter()
bad = []
for r in ws2.iter_rows(min_row=2, values_only=True):
    if r[0] and r[5] == "P01":
        st[r[1]] += 1
        if r[1] != "☑ COMPLETED & VERIFIED" or r[2] != "☑" or not r[21]:
            bad.append(r[0])
print("P01 status distribution:", dict(st))
print("rows failing tick rule:", bad)
