#!/usr/bin/env python3
"""Compact one-line-per-decision digest for contradiction analysis."""
import json

PLAN = "/home/z/my-project/game-v2/docs/plan"
with open(f"{PLAN}/workbook_sheets.json", encoding="utf-8") as f:
    sheets = json.load(f)

rows = sheets["05_DECISIONS"]
hdr = rows[0]
# columns: 0 ID, 1 Origin, 2 Topic, 3 Summary EN, 4 problem, 5 options, 6 Final choice(FA), 7 reason, 8 pros/cons, 9 Affected systems, 10 arch impact, 11 confidence, 12 changeability
out = []
for r in rows[1:]:
    if not r or not r[0]:
        continue
    rid = r[0]
    origin = r[1] if len(r) > 1 else ""
    topic = r[2] if len(r) > 2 else ""
    summary = r[3] if len(r) > 3 else ""
    final = r[6] if len(r) > 6 else ""
    systems = r[9] if len(r) > 9 else ""
    change = r[12] if len(r) > 12 else ""
    out.append(f"**{rid}** [{origin}] {topic}\n   EN: {summary}\n   FA: {final}\n   Systems: {systems} | Changeability: {change}")

with open(f"{PLAN}/digest/decisions_compact.md", "w", encoding="utf-8") as f:
    f.write("\n\n".join(out))
print(f"decisions_compact.md: {len(out)} entries")

# also compact risks
rows = sheets["09_RISKS"]
out = []
for r in rows[1:]:
    if not r or not r[0]:
        continue
    out.append(f"**{r[0]}** [{r[3]}/{r[4]}] {r[1]}\n   Cause: {r[6]}\n   Mitigation: {r[7]}\n   EarlyWarning: {r[8]}\n   Owner: {r[9]} | Phases: {r[10]}")
with open(f"{PLAN}/digest/risks_compact.md", "w", encoding="utf-8") as f:
    f.write("\n\n".join(out))
print(f"risks_compact.md: {len(out)} entries")

# compact DEF/OPT/REJ
rows = sheets["16_DEFERRED_OPTIONAL"]
out = []
for r in rows[1:]:
    if not r or not r[0]:
        continue
    out.append(f"**{r[0]}** [{r[1]}] {r[2]}\n   Desc: {r[3]}\n   Status: {r[4]} | Review: {r[5]} | Hook: {r[6]}")
with open(f"{PLAN}/digest/def_opt_compact.md", "w", encoding="utf-8") as f:
    f.write("\n\n".join(out))
print(f"def_opt_compact.md: {len(out)} entries")

# compact OQ
rows = sheets["06_OPEN_QUESTIONS"]
out = []
for r in rows[1:]:
    if not r or not r[0]:
        continue
    out.append(f"**{r[0]}** {r[2]}\n   Why: {r[3]}\n   Options: {r[4]}\n   Rec: {r[5]}\n   Temp: {r[6]}\n   NeededFrom: {r[7]} | Blocking: {r[8]} | Status: {r[9]} | Linked: {r[10]}")
with open(f"{PLAN}/digest/oq_compact.md", "w", encoding="utf-8") as f:
    f.write("\n\n".join(out))
print(f"oq_compact.md: {len(out)} entries")

# compact prompts
rows = sheets["13_PROMPT_TRACKING"]
out = []
for r in rows[1:]:
    if not r or not r[0] == "" and not r[0]:
        continue
    if not any(r):
        continue
    out.append(f"Prompt {r[0]}: {r[1]}\n   Status: {r[2]}")
with open(f"{PLAN}/digest/prompts_compact.md", "w", encoding="utf-8") as f:
    f.write("\n\n".join(out))
print(f"prompts_compact.md: {len(out)} entries")
