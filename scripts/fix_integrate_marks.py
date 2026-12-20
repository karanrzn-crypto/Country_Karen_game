#!/usr/bin/env python3
"""اصلاح علامت‌گذاری وظایف Integrate با شناسهٔ درست (FAM-EP3-FExx-TKyyy)."""
import openpyxl

PATH = '/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx'
wb = openpyxl.load_workbook(PATH)
ws = wb['چک لیست']

DONE = "✅ انجام شد"
WIP = "🔶 در حال انجام"

# (خانواده، شمارهٔ FE) → وضعیت تأییدشده با شواهد کد
VERDICT = {
    ("ELE", 1): DONE, ("ELE", 3): DONE, ("ELE", 5): DONE, ("ELE", 6): DONE,
    ("ELE", 9): DONE, ("ELE", 10): DONE, ("ELE", 11): DONE, ("ELE", 12): DONE, ("ELE", 13): DONE,
    ("LAW", 7): DONE, ("LAW", 8): DONE,
    ("MIL", 9): DONE, ("MIL", 12): DONE,
    ("AIF", 13): DONE,
    ("WAR", 3): WIP,   # جریان دادهٔ مستقیم ENV→WAR ناقص
    ("ORG", 7): WIP,   # مأموریت صلح روی جنگ اثر دارد اما نه برنامه‌ریزی نیروی MIL
    ("DIP", 2): WIP,   # حافظه‌های AIF و DIP جدا هستند
    ("DIP", 10): WIP,  # casus belli به چرخهٔ عمر WAR متصل نیست
}
FAMS = {f for f, _ in VERDICT}

changed = 0
for row in ws.iter_rows(min_row=4, max_row=2041):
    cell_status, tid_val, title_val = row[0], row[1], row[2]
    tid = str(tid_val.value or "").strip()
    title = str(title_val.value or "").strip()
    if not tid or "↔" not in title:
        continue
    parts = tid.split("-")  # FAM, EPx, FExx, TKyyy
    if len(parts) < 4 or parts[0] not in FAMS or not parts[2].startswith("FE"):
        continue
    try:
        fe = int(parts[2][2:])
    except ValueError:
        continue
    key = (parts[0], fe)
    if key in VERDICT:
        new = VERDICT[key]
        cur = str(cell_status.value or "").strip()
        if cur != new:
            cell_status.value = new
            changed += 1
            print(f"{tid}: {cur[:2] or '⬜'} → {new[:2]}")

wb.save(PATH)
print("تغییرات Integrate:", changed)
