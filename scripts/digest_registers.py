#!/usr/bin/env python3
"""Convert register sheets into readable markdown digests for spec authoring."""
import json, os

PLAN = "/home/z/my-project/game-v2/docs/plan"
OUT = f"{PLAN}/digest"
os.makedirs(OUT, exist_ok=True)

with open(f"{PLAN}/workbook_sheets.json", encoding="utf-8") as f:
    sheets = json.load(f)

def dump(name, out_name, max_col=None, skip_empty=True):
    rows = sheets[name]
    lines = [f"# {name} ({len(rows)-1} data rows)", ""]
    for r in rows:
        cells = [str(c) for c in (r[:max_col] if max_col else r)]
        if skip_empty and not any(cells):
            continue
        lines.append(" | ".join(cells))
        lines.append("")
    path = f"{OUT}/{out_name}.md"
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print(f"{path}: {len(rows)} rows")

dump("05_DECISIONS", "decisions")
dump("14_SYSTEMS", "systems", max_col=10)
dump("09_RISKS", "risks", max_col=11)
dump("16_DEFERRED_OPTIONAL", "deferred_optional")
dump("06_OPEN_QUESTIONS", "open_questions")
dump("07_ASSUMPTIONS", "assumptions", max_col=6)
dump("13_PROMPT_TRACKING", "prompt_tracking", max_col=6)
dump("03_PHASES", "phases")
dump("04_MILESTONES", "milestones")
dump("17_EVIDENCE_POLICY", "evidence_policy")
dump("18_QA_AUDIT", "qa_audit")
dump("12_CHANGELOG", "changelog")
dump("00_GUIDE", "guide")
