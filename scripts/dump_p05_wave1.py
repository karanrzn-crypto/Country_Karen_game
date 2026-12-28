#!/usr/bin/env python3
"""Dump details of specific GEO/ART/UIX P05 tasks for wave-1 planning."""
import json, glob, os

BASE = "/home/z/my-project/game-v2/docs/plan/tasks_by_system"
all_tasks = {}
for f in sorted(glob.glob(os.path.join(BASE, "*.json"))):
    data = json.load(open(f, encoding="utf-8"))
    if isinstance(data, list):
        for t in data:
            all_tasks[t.get("WBS", "?")] = t

targets = [
    "WBS-008015", "WBS-008016", "WBS-008017", "WBS-008018", "WBS-008019",
    "WBS-008020", "WBS-008021", "WBS-008022", "WBS-008023", "WBS-008024",
    "WBS-008025", "WBS-008026", "WBS-008027", "WBS-008035", "WBS-008036",
    "WBS-008047", "WBS-008048", "WBS-008049", "WBS-008050", "WBS-008051",
    "WBS-038039", "WBS-038061", "WBS-038062",
]
for w in targets:
    t = all_tasks.get(w)
    if not t:
        print(f"### {w}: NOT FOUND")
        continue
    print("=" * 100)
    for k in ("WBS", "Title", "System", "Subsystem", "Feature", "Type", "Size", "Risk",
              "Description", "Expected", "Files", "Prerequisites", "Acceptance",
              "Verification", "Hierarchy", "Nominal"):
        v = t.get(k, "")
        print(f"  {k}: {v}")
