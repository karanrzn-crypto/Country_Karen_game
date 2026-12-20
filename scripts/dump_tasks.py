#!/usr/bin/env python3
"""Dump all tasks to JSON for planning."""
import openpyxl, json

PATH = "/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx"
wb = openpyxl.load_workbook(PATH, data_only=True)
ws = wb["چک لیست"]

tasks = []
idx = 0
for r in range(4, ws.max_row + 1):
    a = str(ws.cell(row=r, column=1).value or "")
    if not any(k in a for k in ("✅", "🔶", "⬜")):
        continue
    idx += 1
    tasks.append({
        "idx": idx, "row": r,
        "status": "done" if "✅" in a else ("wip" if "🔶" in a else "todo"),
        "id": str(ws.cell(row=r, column=2).value or ""),
        "title": str(ws.cell(row=r, column=3).value or ""),
        "phase": str(ws.cell(row=r, column=4).value or ""),
        "zone": str(ws.cell(row=r, column=5).value or ""),
        "prio": str(ws.cell(row=r, column=6).value or ""),
        "feature": str(ws.cell(row=r, column=7).value or ""),
    })

json.dump(tasks, open("/home/z/my-project/scripts/all_tasks.json", "w"), ensure_ascii=False, indent=1)
print("total:", len(tasks))

# grouping of first 700 by id-prefix
from collections import Counter, defaultdict
pref_status = defaultdict(lambda: Counter())
for t in tasks[:700]:
    p = t["id"].split("-")[0]
    pref_status[p][t["status"]] += 1
print("\n== FIRST 700 by prefix ==")
for p, c in sorted(pref_status.items()):
    print(f"{p:12s} done={c['done']:3d} wip={c['wip']:3d} todo={c['todo']:3d}")

# same for all
pref_all = defaultdict(lambda: Counter())
for t in tasks:
    p = t["id"].split("-")[0]
    pref_all[p][t["status"]] += 1
print("\n== ALL by prefix ==")
for p, c in sorted(pref_all.items()):
    print(f"{p:12s} done={c['done']:3d} wip={c['wip']:3d} todo={c['todo']:3d}")
