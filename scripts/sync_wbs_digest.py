#!/usr/bin/env python3
"""Sync stale docs/plan/wbs_all.json statuses from the authoritative xlsx workbook."""
import json
from openpyxl import load_workbook

XLSX = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
JSON = "/home/z/my-project/game-v2/docs/plan/wbs_all.json"

wb = load_workbook(XLSX, read_only=True)
ws = wb["02_WBS_MASTER"]
rows = list(ws.iter_rows(values_only=True))

truth = {}
for r in rows[1:]:
    if r[0] and str(r[0]).startswith("WBS-"):
        truth[r[0]] = {"Status": r[1], "Done": r[2], "Evidence": str(r[21] or ""), "Independent": str(r[22] or "")}

with open(JSON, encoding="utf-8") as f:
    tasks = json.load(f)

patched = 0
for t in tasks:
    w = truth.get(t["WBS"])
    if not w:
        continue
    for k in ("Status", "Done"):
        if t.get(k) != w[k]:
            t[k] = w[k]
            patched += 1
    t["Evidence"] = w["Evidence"]
    t["Independent"] = w["Independent"]

with open(JSON, "w", encoding="utf-8") as f:
    json.dump(tasks, f, ensure_ascii=False, indent=1)

done = sum(1 for t in tasks if t["Status"] == "☑ COMPLETED & VERIFIED")
print(f"patched fields: {patched}; total completed in digest: {done}/{len(tasks)}")
