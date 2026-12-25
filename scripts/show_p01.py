#!/usr/bin/env python3
"""Print P01 task details for given systems, plus register digests."""
import json, sys

PLAN = "/home/z/my-project/game-v2/docs/plan"

def load_tasks(sys_id):
    with open(f"{PLAN}/tasks_by_system/{sys_id}.json", encoding="utf-8") as f:
        return json.load(f)

def show(sys_id):
    ts = load_tasks(sys_id)
    p01 = [t for t in ts if t.get("Phase") == "P01"]
    p01.sort(key=lambda t: t["WBS"])
    print(f"\n{'='*100}\n{sys_id} — P01 tasks ({len(p01)})\n{'='*100}")
    for t in p01:
        print(f"\n--- {t['WBS']} [{t.get('Risk','?')}|{t.get('Type','?')}|{t.get('Size','?')}] {t.get('Title','')}")
        print(f"    SUBSYS: {t.get('Subsystem')} | FEATURE: {t.get('Feature')}")
        print(f"    FILES: {t.get('Files')}")
        print(f"    PREREQ: {t.get('Prerequisites')}")
        print(f"    DESC: {t.get('Description')}")
        print(f"    OUTPUT: {t.get('Expected')}")
        print(f"    ACCEPT: {t.get('Acceptance')}")
        print(f"    VERIFY: {t.get('Verification')}")

for s in sys.argv[1:]:
    show(s)
