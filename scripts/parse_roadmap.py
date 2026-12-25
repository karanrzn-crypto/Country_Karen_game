#!/usr/bin/env python3
"""Parse Game_Roadmap_latest.xlsx into structured JSON digests for the build process.

Paths are resolved relative to this script's location inside the repo
(game-v2/scripts/): the workbook lives at docs/plan/Game_Roadmap_latest.xlsx.
"""
import json, os, sys
from openpyxl import load_workbook

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "docs", "plan", "Game_Roadmap_latest.xlsx")
OUT = os.path.join(HERE, "..", "docs", "plan")
SRC = os.path.abspath(SRC)
OUT = os.path.abspath(OUT)
os.makedirs(OUT, exist_ok=True)
os.makedirs(f"{OUT}/tasks_by_system", exist_ok=True)

wb = load_workbook(SRC, data_only=False)
print("SHEETS:")
for name in wb.sheetnames:
    ws = wb[name]
    print(f"  {name}: {ws.max_row} rows x {ws.max_column} cols")

def cell_str(v):
    if v is None:
        return ""
    if isinstance(v, (int, float)):
        return v
    return str(v).strip()

def rows_of(name):
    ws = wb[name]
    return [[cell_str(c) for c in row] for row in ws.iter_rows(values_only=True)]

# ---------- WBS MASTER ----------
wbs_rows = rows_of("02_WBS_MASTER")
# find header row
hdr_idx = None
for i, r in enumerate(wbs_rows):
    if any(isinstance(c, str) and c.startswith("WBS ID") for c in r):
        hdr_idx = i
        break
assert hdr_idx is not None, "header not found"
hdr = wbs_rows[hdr_idx]
# normalize header names (first token of each), keep FIRST occurrence (Risk col 12, not Risk refs)
cols = {}
for j, h in enumerate(hdr):
    if h:
        key = str(h).split()[0].strip()
        if key not in cols:
            cols[key] = j
# risk refs column (second Risk column) for reference
risk_cols = [j for j, h in enumerate(hdr) if str(h).split()[0].strip() == 'Risk']
riskrefs_idx = risk_cols[1] if len(risk_cols) > 1 else None
print("\nWBS columns:", list(cols.keys()))

tasks = []
for r in wbs_rows[hdr_idx + 1:]:
    if not r or not r[cols.get("WBS", 0)]:
        continue
    t = {k: r[j] if j < len(r) else "" for k, j in cols.items()}
    if riskrefs_idx is not None:
        t["RiskRefs"] = r[riskrefs_idx] if riskrefs_idx < len(r) else ""
    tasks.append(t)
print(f"Total tasks parsed: {len(tasks)}")

# save full WBS json
with open(f"{OUT}/wbs_all.json", "w", encoding="utf-8") as f:
    json.dump(tasks, f, ensure_ascii=False, indent=1)

# split by system
by_sys = {}
for t in tasks:
    by_sys.setdefault(t.get("System", "?"), []).append(t)
for sys_id, ts in sorted(by_sys.items()):
    with open(f"{OUT}/tasks_by_system/{sys_id}.json", "w", encoding="utf-8") as f:
        json.dump(ts, f, ensure_ascii=False, indent=1)

# phases summary
by_phase = {}
for t in tasks:
    by_phase.setdefault(t.get("Phase", "?"), []).append(t)
print("\nTasks per phase:")
for p in sorted(by_phase):
    print(f"  {p}: {len(by_phase[p])}")

print("\nTasks per system:")
for s in sorted(by_sys):
    p01 = [t for t in by_sys[s] if t.get("Phase") == "P01"]
    print(f"  {s}: total={len(by_sys[s])}  P01={len(p01)}")

# ---------- P01 compact index ----------
p01 = [t for t in tasks if t.get("Phase") == "P01"]
p01.sort(key=lambda t: t["WBS"])
with open(f"{OUT}/p01_index.json", "w", encoding="utf-8") as f:
    json.dump([{
        "wbs": t.get("WBS"), "title": t.get("Title"), "system": t.get("System"),
        "subsystem": t.get("Subsystem"), "risk": t.get("Risk"), "type": t.get("Type"),
        "size": t.get("Size"), "prereqs": t.get("Prerequisites"),
        "files": t.get("Files"), "acceptance": t.get("Acceptance"),
        "verification": t.get("Verification"), "output": t.get("Expected"),
    } for t in p01], f, ensure_ascii=False, indent=1)
print(f"\nP01 tasks: {len(p01)}")

# ---------- other sheets: dump structured ----------
registers = {}
for name in wb.sheetnames:
    if name in ("02_WBS_MASTER",):
        continue
    registers[name] = rows_of(name)
with open(f"{OUT}/workbook_sheets.json", "w", encoding="utf-8") as f:
    json.dump(registers, f, ensure_ascii=False, indent=1)
print("\nRegister sheets dumped:", list(registers.keys()))

# print small previews of key register sheets
for name in ["05_DECISIONS", "14_SYSTEMS", "09_RISKS", "16_DEFERRED_OPTIONAL",
             "06_OPEN_QUESTIONS", "07_ASSUMPTIONS", "13_PROMPT_TRACKING",
             "03_PHASES", "04_MILESTONES", "17_EVIDENCE_POLICY", "12_CHANGELOG"]:
    if name in registers:
        rows = registers[name]
        print(f"\n===== {name} (first 4 rows) =====")
        for r in rows[:4]:
            print(" | ".join(str(c)[:60] for c in r[:12] if c != ""))
