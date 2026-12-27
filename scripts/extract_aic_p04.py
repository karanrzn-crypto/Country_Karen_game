#!/usr/bin/env python3
"""Extract remaining P04 AIC tasks (WBS-034027..034042) with full detail."""
import json

with open('/home/z/my-project/game-v2/docs/plan/tasks_by_system/AIC.json') as f:
    tasks = json.load(f)

remaining = [t for t in tasks if t.get('Phase') == 'P04']
print(f"Total AIC tasks: {len(tasks)}, P04 remaining: {len(remaining)}\n")

for t in remaining:
    print("=" * 80)
    print(f"{t['WBS']}  [{t.get('Status','?')}]  Risk={t.get('Risk')}  Type={t.get('Type')}  Size={t.get('Size')}")
    print(f"Title: {t.get('Title')}")
    print(f"Subsystem: {t.get('Subsystem')} | Feature: {t.get('Feature')}")
    print(f"Description: {t.get('Description')}")
    print(f"Expected: {t.get('Expected')}")
    print(f"Files: {t.get('Files')}")
    print(f"Prereq: {t.get('Prerequisites')}")
    print(f"Dependents: {t.get('Dependents')}")
    print(f"Acceptance: {t.get('Acceptance')}")
    print(f"Verification: {t.get('Verification')}")
