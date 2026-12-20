#!/usr/bin/env python3
"""Detailed per-milestone and per-domain breakdown of the WBS tracker."""
import openpyxl
from collections import Counter, defaultdict

wb = openpyxl.load_workbook('/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx', data_only=True)
ws = wb['چک لیست']

tasks = []
for row in ws.iter_rows(min_row=4, max_row=2041, values_only=True):
    status, tid, title, phase, domain, prio, feature, note = row[:8]
    if not tid:
        continue
    tasks.append(dict(status=str(status or '').strip(), tid=str(tid).strip(),
                      title=str(title or '')[:60], phase=str(phase or '').strip(),
                      domain=str(domain or '').strip(), prio=str(prio or '').strip()))

print("TOTAL TASKS:", len(tasks))

def sk(s):
    if '✅' in s: return 'done'
    if '🔶' in s: return 'wip'
    return 'todo'

# Per phase
ph = defaultdict(Counter)
for t in tasks:
    ph[t['phase']][sk(t['status'])] += 1
print("\n=== PER PHASE (M0..M8) ===")
for p in sorted(ph, key=lambda x: (len(x), x)):
    c = ph[p]
    tot = sum(c.values())
    print(f"{p:8} total={tot:4}  done={c['done']:4}  wip={c['wip']:3}  todo={c['todo']:4}  ({100*c['done']/tot:.0f}%)")

# Per domain
dm = defaultdict(Counter)
for t in tasks:
    dm[t['domain']][sk(t['status'])] += 1
print("\n=== PER DOMAIN ===")
for d, c in sorted(dm.items(), key=lambda kv: kv[1]['todo'], reverse=True):
    tot = sum(c.values())
    print(f"{d[:40]:42} tot={tot:4} done={c['done']:4} todo={c['todo']:4}")

# Global counters
g = Counter(sk(t['status']) for t in tasks)
print("\nGLOBAL:", dict(g))

# Prefix-based (task family) counts of remaining
fam = defaultdict(Counter)
for t in tasks:
    pref = t['tid'].split('-')[0]
    fam[pref][sk(t['status'])] += 1
print("\n=== PER FAMILY PREFIX ===")
for f, c in sorted(fam.items()):
    tot = sum(c.values())
    print(f"{f:8} tot={tot:4} done={c['done']:4} wip={c['wip']:3} todo={c['todo']:4}")
