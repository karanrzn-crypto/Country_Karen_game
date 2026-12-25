#!/usr/bin/env python3
"""Analyze P01 prerequisite graph across all systems."""
import json
from collections import defaultdict

PLAN = "/home/z/my-project/game-v2/docs/plan"

with open(f"{PLAN}/wbs_all.json", encoding="utf-8") as f:
    all_tasks = json.load(f)

p01 = [t for t in all_tasks if t.get("Phase") == "P01"]
by_id = {t["WBS"]: t for t in all_tasks}

# which P01 tasks have prereqs
with_prereq = [t for t in p01 if t.get("Prerequisites")]
print(f"P01 tasks with prereqs: {len(with_prereq)} / {len(p01)}")

# Are prereqs inside P01 or outside?
outside = defaultdict(list)
for t in with_prereq:
    for p in [x.strip() for x in str(t.get("Prerequisites", "")).split(",") if x.strip()]:
        pt = by_id.get(p)
        if pt and pt.get("Phase") != "P01":
            outside[pt.get("Phase")].append((t["WBS"], p))
for ph, lst in sorted(outside.items()):
    print(f"  prereqs in other phase {ph}: {len(lst)} e.g. {lst[:3]}")

# tasks whose prereqs are all outside P01 or empty => ready
def ready(t):
    for p in [x.strip() for x in str(t.get("Prerequisites", "")).split(",") if x.strip()]:
        pt = by_id.get(p)
        if pt and pt.get("Phase") == "P01" and pt.get("WBS") != t["WBS"]:
            return False
    return True

rdy = [t for t in p01 if ready(t)]
print(f"\nP01 tasks with no P01-internal prereqs (startable once FND gate passes): {len(rdy)}")

# P01 chains: for each system, the internal dependency chain
by_sys = defaultdict(list)
for t in p01:
    by_sys[t["System"]].append(t)
print("\nPer-system P01 internal prereq edges:")
for s in sorted(by_sys):
    edges = []
    for t in by_sys[s]:
        for p in [x.strip() for x in str(t.get("Prerequisites", "")).split(",") if x.strip()]:
            pt = by_id.get(p)
            if pt and pt.get("Phase") == "P01" and pt.get("System") == s:
                edges.append(f"{p[-6:]}->{t['WBS'][-6:]}")
    print(f"  {s}: {len(by_sys[s])} tasks, {len(edges)} internal edges: {', '.join(edges[:8])}{' ...' if len(edges) > 8 else ''}")

# check the FND gate dependency: WBS-001023 blocks which P01 tasks?
gate = by_id.get("WBS-001023")
print(f"\nFND gate (WBS-001023) dependents count field: {gate.get('Dependents')[:200] if gate else 'N/A'}")
print(f"Gate dependents #: {gate.get('Dependents')}")

# how many P01 tasks list WBS-001023 in Prerequisites?
blocked_by_gate = [t["WBS"] for t in p01 if "WBS-001023" in str(t.get("Prerequisites", ""))]
print(f"\nP01 tasks whose prereq includes the gate WBS-001023: {len(blocked_by_gate)}")
print("examples:", blocked_by_gate[:15])

# Cross-system prereqs within P01
cross = []
for t in p01:
    for p in [x.strip() for x in str(t.get("Prerequisites", "")).split(",") if x.strip()]:
        pt = by_id.get(p)
        if pt and pt.get("Phase") == "P01" and pt.get("System") != t["System"]:
            cross.append((p, pt.get("System"), t["WBS"], t["System"]))
print(f"\nCross-system P01 edges: {len(cross)}")
for c in cross[:40]:
    print("  ", c)
