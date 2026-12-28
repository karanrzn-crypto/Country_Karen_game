#!/usr/bin/env python3
"""Extract and analyze P05 tasks from the v2 roadmap task files."""
import json, glob, os
from collections import defaultdict

BASE = "/home/z/my-project/game-v2/docs/plan/tasks_by_system"
files = sorted(glob.glob(os.path.join(BASE, "*.json")))

all_tasks = {}       # WBS -> task dict
by_phase = defaultdict(list)

for f in files:
    try:
        data = json.load(open(f, encoding="utf-8"))
    except Exception as e:
        print(f"ERROR loading {f}: {e}")
        continue
    if not isinstance(data, list):
        continue
    for t in data:
        wbs = t.get("WBS", "?")
        all_tasks[wbs] = t
        by_phase[t.get("Phase", "?")].append(t)

p05 = by_phase.get("P05", [])
print(f"Total tasks across all files: {len(all_tasks)}")
print(f"P05 tasks: {len(p05)}")

# Status breakdown
status_counts = defaultdict(int)
for t in p05:
    status_counts[t.get("Status", "?")] += 1
print("\n-- P05 status breakdown --")
for s, c in sorted(status_counts.items(), key=lambda x: -x[1]):
    print(f"  {s!r}: {c}")

# System breakdown
sys_counts = defaultdict(int)
for t in p05:
    sys_counts[(t.get("System", "?"), t.get("Subsystem", "?"))] += 1
print("\n-- P05 by System/Subsystem --")
for (s, sub), c in sorted(sys_counts.items()):
    print(f"  {s} / {sub}: {c}")

# Completed set (global, for prerequisite check)
def is_done(t):
    st = t.get("Status", "")
    return "COMPLETED" in st.upper()

done_wbs = {w for w, t in all_tasks.items() if is_done(t)}

# P05 incomplete tasks, check readiness
incomplete = [t for t in p05 if not is_done(t)]
print(f"\n-- P05 incomplete: {len(incomplete)} --")

def parse_prereqs(t):
    pr = t.get("Prerequisites", "")
    if not pr:
        return []
    return [p.strip() for p in pr.replace(";", ",").split(",") if p.strip()]

ready, blocked = [], []
for t in incomplete:
    prs = parse_prereqs(t)
    open_prs = [p for p in prs if p in all_tasks and not is_done(all_tasks[p])]
    if not open_prs:
        ready.append(t)
    else:
        blocked.append((t, open_prs))

print(f"\n-- READY P05 tasks (prereqs all done): {len(ready)} --")
for t in sorted(ready, key=lambda x: x.get("WBS", "")):
    prs = parse_prereqs(t)
    print(f"  {t['WBS']} [{t.get('Risk','?')}|{t.get('Type','?')}|{t.get('Size','?')}] {t.get('Title','')[:90]}")
    print(f"      Subsys: {t.get('Subsystem','')} | Feature: {t.get('Feature','')[:60]} | Prereqs(done): {len(prs)}")

print(f"\n-- BLOCKED P05 tasks: {len(blocked)} --")
for t, open_prs in sorted(blocked, key=lambda x: x[0].get("WBS", ""))[:40]:
    print(f"  {t['WBS']} blocked by: {','.join(open_prs[:6])}")

# Show first 25 incomplete with full fields for wave planning
print("\n-- DETAIL: first 20 ready tasks (full) --")
for t in sorted(ready, key=lambda x: x.get("WBS", ""))[:20]:
    print("=" * 100)
    for k in ("WBS", "Title", "System", "Subsystem", "Feature", "Type", "Size", "Risk",
              "Description", "Expected", "Files", "Prerequisites", "Acceptance",
              "Verification", "Hierarchy"):
        v = t.get(k, "")
        print(f"  {k}: {v}")
