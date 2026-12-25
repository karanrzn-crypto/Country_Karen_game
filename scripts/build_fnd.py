#!/usr/bin/env python3
"""Fill {{MARKER}} tables in docs/spec/FND.md from the workbook (no manual transcription)."""
import json, re

PLAN = "/home/z/my-project/game-v2/docs/plan"
FND = "/home/z/my-project/game-v2/docs/spec/FND.md"

with open(f"{PLAN}/workbook_sheets.json", encoding="utf-8") as f:
    sheets = json.load(f)

def esc(s):
    return str(s).replace("|", "\\|").replace("\n", " ").strip()

# ---- SCOPE_FUTURE_TABLE: all DEF/OPT/REJ ids exactly once ----
rows = sheets["16_DEFERRED_OPTIONAL"]
lines = ["| شناسه | نوع | عنوان | وضعیت | نقطهٔ بازبینی | قلاب حفظ‌شده |", "|---|---|---|---|---|---|"]
cat = {"DEF": "۲ — توسعهٔ آینده (پذیرفته)", "OPT": "۳ — تأییدنشده", "REJ": "۳ — ردشده (تصمیم کاربر)"}
for r in rows[1:]:
    if not r or not r[0]:
        continue
    rid = str(r[0])
    kind = cat.get(rid.split("-")[0], "۳")
    lines.append(f"| {rid} | {kind} | {esc(r[2])} | {esc(r[4])} | {esc(r[5])} | {esc(r[6])} |")
scope_future = "\n".join(lines)

# ---- OQ_TABLE: 13 open questions ----
rows = sheets["06_OPEN_QUESTIONS"]
charter = {"OQ-001", "OQ-005", "OQ-006", "OQ-009", "OQ-010"}
owner_map = {"OQ-001": "data", "OQ-002": "designer", "OQ-003": "ui", "OQ-004": "designer",
             "OQ-005": "designer", "OQ-006": "data", "OQ-007": "designer", "OQ-008": "data",
             "OQ-009": "architect", "OQ-010": "architect", "OQ-011": "designer",
             "OQ-012": "implementer", "OQ-013": "designer"}
lines = ["| شناسه | موضوع | سطح | مالک | فاز/نقطهٔ حل | وضعیت | توصیهٔ فعلی |", "|---|---|---|---|---|---|---|"]
for r in rows[1:]:
    if not r or not r[0] or not str(r[0]).startswith("OQ-"):
        continue
    oid = str(r[0])
    lvl = "منشوری" if oid in charter else "دامنه‌ای"
    lines.append(f"| {oid} | {esc(r[2])} | {lvl} | {owner_map.get(oid,'designer')} | {esc(r[7])} | {esc(r[9])} | {esc(r[5])} |")
oq_table = "\n".join(lines)

# ---- OPEN_RESOLVED_TABLE ----
lines = ["| شناسه | موضوع | حل‌شده با |", "|---|---|---|"]
for r in rows[1:]:
    if not r or not r[0] or not str(r[0]).startswith("OPEN-"):
        continue
    lines.append(f"| {r[0]} | {esc(r[2])} | {esc(r[6])} |")
open_resolved = "\n".join(lines)

# ---- ASM_TABLE ----
rows = sheets["07_ASSUMPTIONS"]
lines = ["| شناسه | فرض | اطمینان | بازبینی در |", "|---|---|---|---|"]
for r in rows[1:]:
    if not r or not r[0]:
        continue
    lines.append(f"| {r[0]} | {esc(r[1])} | {esc(r[2])} | {esc(r[3])} |")
asm_table = "\n".join(lines)

# ---- RISK_TABLE: 58 rows ----
rows = sheets["09_RISKS"]
lines = ["| شناسه | ریسک | احتمال | شدت | مالک | فازها |", "|---|---|---|---|---|---|"]
n = 0
for r in rows[1:]:
    if not r or not r[0]:
        continue
    n += 1
    lines.append(f"| {r[0]} | {esc(r[1])} | {esc(r[3])} | {esc(r[4])} | {esc(r[9])} | {esc(r[10])} |")
assert n == 58, f"expected 58 risks, got {n}"
risk_table = "\n".join(lines)

# ---- PROMPT_TABLE: prompts 1..40 ----
rows = sheets["13_PROMPT_TRACKING"]
lines = ["| # | عنوان | وضعیت در این نقشه‌راه |", "|---|---|---|"]
prompts = {}
for r in rows[1:]:
    if not r or r[0] == "" or r[0] is None:
        continue
    try:
        num = int(r[0])
    except (ValueError, TypeError):
        continue
    prompts[num] = (r[1], r[2] if len(r) > 2 else "")
for i in range(1, 41):
    title, status = prompts.get(i, ("?", "?"))
    if i == 40:
        status_disp = "جاری — از همین پرامپت، دفترکار v1.0 تولید شد"
    else:
        status_disp = str(status)
    lines.append(f"| {i} | {esc(title)} | {esc(status_disp)} |")
prompt_table = "\n".join(lines)

with open(FND, encoding="utf-8") as f:
    doc = f.read()

for marker, content in [("|SCOPE_FUTURE_TABLE|", None)]:
    pass  # markers use {{NAME}} syntax below

subs = {
    "{{SCOPE_FUTURE_TABLE}}": scope_future,
    "{{OQ_TABLE}}": oq_table,
    "{{OPEN_RESOLVED_TABLE}}": open_resolved,
    "{{ASM_TABLE}}": asm_table,
    "{{RISK_TABLE}}": risk_table,
    "{{PROMPT_TABLE}}": prompt_table,
}
for m, c in subs.items():
    if m not in doc:
        print(f"WARNING: marker {m} not found in FND.md")
    doc = doc.replace(m, c)

leftover = re.findall(r"\{\{[A-Z_]+\}\}", doc)
if leftover:
    raise SystemExit(f"ERROR: unfilled markers: {leftover}")

with open(FND, "w", encoding="utf-8") as f:
    f.write(doc)

# quick word counts for identity paragraph / charter / 3d note
idm = re.search(r"\*\*پاراگراف هویت[^*]*\*\*:\s*\n\n(.*?)\n\n", doc, re.S)
if idm:
    print("identity words:", len(idm.group(1).split()))
chm = re.search(r"\*\*منشور پروژه[^*]*\*\*:\s*\n\n(.*?)\n\n##", doc, re.S)
if chm:
    print("charter words:", len(chm.group(1).split()))
d3m = re.search(r"\*\*یادداشت سازگاری حالت سه‌بعدی[^*]*\*\*:(.*?)\n\n###", doc, re.S)
if d3m:
    print("3d note words:", len(d3m.group(1).split()))
print("FND.md filled OK, length:", len(doc))
