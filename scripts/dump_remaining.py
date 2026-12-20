#!/usr/bin/env python3
"""Dump remaining (todo/wip) task titles per family to a text file for build specs."""
import openpyxl

wb = openpyxl.load_workbook('/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx', data_only=True)
ws = wb['چک لیست']

FAMS = ['AIF','ELE','LAW','ORG','LOG','URB','ENV','WAR','MIL','DIP','TEC','EVT','INT','SAV','PRF','BAL','REL','GOV','UIF']
out = open('/home/z/my-project/scripts/remaining_tasks.txt', 'w')

fam_tasks = {}
for row in ws.iter_rows(min_row=4, max_row=2041, values_only=True):
    status, tid, title, phase, domain, prio, feature = [str(x or '') for x in row[:7]]
    if not tid:
        continue
    fam = tid.split('-')[0]
    if fam not in FAMS or '✅' in status:
        continue
    fam_tasks.setdefault(fam, []).append((tid, title.strip(), feature.strip(), '🔶' if '🔶' in status else '⬜'))

for fam in FAMS:
    ts = fam_tasks.get(fam, [])
    out.write(f"\n{'='*70}\nFAMILY {fam} — {len(ts)} remaining\n{'='*70}\n")
    for tid, title, feature, st in ts:
        out.write(f"{tid} [{st}] {feature[:28]:30} {title[:95]}\n")
out.close()
print("written", sum(len(v) for v in fam_tasks.values()), "remaining tasks")
for fam in FAMS:
    print(fam, len(fam_tasks.get(fam, [])))
