#!/usr/bin/env python3
"""List remaining (not done) P02 tasks from the roadmap workbook."""
from openpyxl import load_workbook

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"
wb = load_workbook(PATH, read_only=True, data_only=True)
ws = wb["02_WBS_MASTER"]
rows = list(ws.iter_rows(values_only=True))
header = rows[0]
idx = {h: i for i, h in enumerate(header) if h}

# find relevant columns
def col(name):
    return idx.get(name)

# fixed indices from bilingual header:
# 0 WBS, 2 Done tick, 3 Title, 4 System, 5 Phase, 12 Risk, 16 Prereq, 36 Counted done
remaining = []
done_count = 0
total = 0
for r in rows[1:]:
    if not r or not r[0]:
        continue
    phase = str(r[5]) if r[5] is not None else ""
    if not phase.strip().startswith("P02"):
        continue
    total += 1
    doneflag = r[36] if len(r) > 36 else None
    wbs = r[0]
    title = r[3] if len(r) > 3 else ""
    system = r[4] if len(r) > 4 else ""
    risk = r[12] if len(r) > 12 else ""
    prereq = r[16] if len(r) > 16 else ""
    if doneflag == 1:
        done_count += 1
    else:
        remaining.append((wbs, title, system, risk, prereq, doneflag))

print(f"P02 total={total} done={done_count} remaining={len(remaining)}")
print()
for wbs, title, system, risk, prereq, flag in remaining:
    print(f"{wbs} | {system} | risk={risk} | done={flag}")
    print(f"   TITLE: {title}")
    if prereq:
        print(f"   PREREQ: {prereq}")
    print()
