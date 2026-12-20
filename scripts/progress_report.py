#!/usr/bin/env python3
"""Report progress by milestone + first-700 status from the WBS tracker."""
import openpyxl, re, json, sys

PATH = "/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx"
wb = openpyxl.load_workbook(PATH, data_only=True)
print("SHEETS:", wb.sheetnames)
ws = wb["چک لیست"]

# find header row and columns
hdr_row = None
for r in range(1, 8):
    vals = [str(ws.cell(row=r, column=c).value or "") for c in range(1, 10)]
    if any("ID" in v or "شناسه" in v or "مرحله" in v for v in vals):
        hdr_row = r
        print("HDR", r, vals)
        break

# scan all rows: columns A..F
rows = []
for r in range(1, ws.max_row + 1):
    vals = [ws.cell(row=r, column=c).value for c in range(1, 8)]
    if all(v is None for v in vals):
        continue
    rows.append((r, vals))

print("non-empty rows:", len(rows))
# print first 8 rows raw
for r, vals in rows[:8]:
    print(r, [str(v)[:40] if v is not None else "" for v in vals])

# detect status strings
from collections import Counter
statuses = Counter()
done_ids = []
total_tasks = 0
for r, vals in rows:
    a = str(vals[0] or "")
    b = str(vals[1] or "")
    if "✅" in a:
        statuses["done"] += 1
        done_ids.append((r, b))
        total_tasks += 1
    elif "🔶" in a:
        statuses["wip"] += 1
        total_tasks += 1
    elif "⬜" in a:
        statuses["todo"] += 1
        total_tasks += 1

print("STATUSES:", dict(statuses), "total tracked:", total_tasks)

# milestone distribution: assume column B holds IDs like M0-... or column with مرحله
mile = Counter()
done_mile = Counter()
first700_todo = []
first700_done = 0
task_index = 0
for r, vals in rows:
    a = str(vals[0] or "")
    is_task = ("✅" in a) or ("🔶" in a) or ("⬜" in a)
    if not is_task:
        continue
    task_index += 1
    # find milestone: look in any column for M\d
    m = None
    for v in vals:
        s = str(v or "")
        mm = re.match(r"^M(\d)", s.strip())
        if mm:
            m = "M" + mm.group(1)
            break
    if m:
        mile[m] += 1
        if "✅" in a:
            done_mile[m] += 1
    if task_index <= 700:
        if "✅" in a:
            first700_done += 1
        else:
            first700_todo.append((task_index, r, str(vals[1] or "")[:30], m))

print("MILESTONES:", dict(sorted(mile.items())))
print("DONE BY MILESTONE:", dict(sorted(done_mile.items())))
print("FIRST-700: done =", first700_done, "todo =", len(first700_todo))
print("first 15 todo in first-700:")
for t in first700_todo[:15]:
    print("  ", t)
# global progress cell G1
for r in range(1, 4):
    for c in range(1, 12):
        v = ws.cell(row=r, column=c).value
        if v is not None and str(v).strip():
            print("G-CELL", r, c, str(v)[:80])
