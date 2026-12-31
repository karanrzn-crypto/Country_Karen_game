#!/usr/bin/env python3
"""wave89_digest_sync.py — sync the wave-8/9 flips into the digests:
tasks_by_system/GEO.json (per-task Status/Evidence/Independent from the
workbook, the sync_wbs_digest pattern) + workbook_sheets.json regeneration
(all sheets but 02_WBS_MASTER, the wave-5 pattern)."""
import json

from openpyxl import load_workbook

WB = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
WBS_ALL = "/home/z/my-project/game-v2/docs/plan/wbs_all.json"
GEO_DIGEST = "/home/z/my-project/game-v2/docs/plan/tasks_by_system/GEO.json"
SHEETS_DIGEST = "/home/z/my-project/game-v2/docs/plan/workbook_sheets.json"

WAVE_TASKS = ["WBS-008024", "WBS-008025", "WBS-008028", "WBS-008053", "WBS-008029", "WBS-008054"]

wb = load_workbook(WB, read_only=True, data_only=False)
ws = wb["02_WBS_MASTER"]
rows = list(ws.iter_rows(values_only=True))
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

# workbook_sheets.json regeneration (all sheets but WBS)
def cell_str(c):
    if c is None:
        return ""
    return str(c)

wb2 = load_workbook(WB, read_only=True)
registers = {}
for name in wb2.sheetnames:
    if name in ("02_WBS_MASTER",):
        continue
    registers[name] = [
        [cell_str(c) for c in row] for row in wb2[name].iter_rows(values_only=True)
    ]
with open(SHEETS_DIGEST, "w", encoding="utf-8") as f:
    json.dump(registers, f, ensure_ascii=False, indent=1)
print(f"workbook_sheets.json regenerated: {len(registers)} sheets")
