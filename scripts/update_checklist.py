#!/usr/bin/env python3
# ─── به‌روزرسانی چک‌لیست WBS پس از v0.2 ───────────────────────────────────
# فقط زنجیره‌هایی علامت می‌خورند که مکانیک اصلی‌شان در بازی پیاده و تست شده است.
import openpyxl, warnings, sys
warnings.filterwarnings("ignore")

PATH = "/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx"
DONE = "✅ انجام شد"
TODO = "⬜ شروع نشده"

# زنجیره‌های تکمیل‌شده بر اساس دامنه (مستقل از شمارهٔ EP) — ارزیابی v0.2
DONE_BY_DOM = {
    "MAC": list(range(1, 22)),
    "POP": [1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22],
    "AGR": [1, 2, 7, 8, 9, 10, 11, 12, 13, 14],
    "RES": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13],
    "IND": list(range(1, 14)),
    "MKT": [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
    "TRD": list(range(1, 11)),
    "GOV": [1, 3, 5, 7, 8, 9],
    "ELE": [1, 4, 5, 6, 7, 8, 9, 11, 12, 13],
    "LAW": list(range(1, 12)),
    "DIP": list(range(1, 12)),
    "ORG": [3, 4, 7, 8],
    "MIL": list(range(1, 13)),
    "WAR": [1, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17],
    "LOG": [1, 2, 3, 5, 6, 7, 8, 10, 11],
    "URB": [1, 2, 3, 4, 5, 6, 7, 8, 10],
    "INT": list(range(1, 8)),
    "ENV": list(range(1, 12)),
    "TEC": list(range(1, 10)),
    "EVT": [1, 2, 3, 4, 5, 6, 7, 9],
    "AIF": list(range(1, 15)),
    "UIF": list(range(1, 15)),
    "SAV": list(range(1, 7)),
    "PRF": list(range(1, 6)),
    "BAL": list(range(1, 11)),
    "REL": list(range(1, 10)),
}

# وظایف مستقل تکمیل‌شده (M0/M1)
DONE_STANDALONE = {
    "GOV-001", "GOV-002", "GOV-003", "GOV-005", "GOV-006", "GOV-007", "GOV-009", "GOV-010", "GOV-012",
    *[f"DSN-PR{n:02d}" for n in range(1, 41)],
    "ARC-001", "ARC-003", "ARC-004", "ARC-006", "ARC-009", "ARC-010", "ARC-011", "ARC-013", "ARC-015",
    "GEO-001", "GEO-002", "GEO-003", "GEO-005", "GEO-008", "GEO-009", "GEO-010", "GEO-011", "GEO-013", "GEO-014",
    *[f"SCN-{n:03d}" for n in range(1, 10)],
    "CTR-002", "CTR-003", "CTR-004", "CTR-005", "CTR-006", "CTR-007", "CTR-008", "CTR-009",
    "TIM-003", "TIM-004", "TIM-007",
}

wb = openpyxl.load_workbook(PATH)
ws = wb["چک لیست"]

def chain_done(tid: str) -> bool:
    # قالب: DOM-EPn-FEnn-TKmmm — تطبیق بر دامنه و شمارهٔ ویژگی
    parts = tid.split("-")
    if len(parts) != 4 or not parts[3].startswith("TK") or not parts[2].startswith("FE"):
        return False
    try:
        fe = int(parts[2][2:])
    except ValueError:
        return False
    return fe in DONE_BY_DOM.get(parts[0], [])

marked = 0
already = 0
for r in range(4, ws.max_row + 1):
    tid = ws.cell(r, 2).value
    if not tid:
        continue
    cur = ws.cell(r, 1).value
    if cur == DONE:
        already += 1
        continue
    if tid in DONE_STANDALONE or chain_done(str(tid)):
        ws.cell(r, 1).value = DONE
        marked += 1

wb.save(PATH)
print(f"newly marked: {marked}, already done: {already}, total done: {marked + already}")
print(f"progress: {(marked + already) / 2038 * 100:.1f}%")
