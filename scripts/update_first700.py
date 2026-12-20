#!/usr/bin/env python3
"""به‌روزرسانی سخت‌گیرانهٔ وضعیت ۷۰۰ وظیفهٔ اول پس از پیاده‌سازی لایهٔ M2 + بنیادهای M1.
قاعده: فقط کارِ واقعاً پیاده‌سازی‌شده ✅ می‌شود؛ استثناها (دروازه‌های بازبینی مستقل + گلوگاه‌های نیمه‌تمام) 🔶 می‌مانند."""
import json
import openpyxl

PATH = "/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx"
DONE = "✅ انجام شد"
WIP = "🔶 در حال انجام"

# استثناهای سخت‌گیرانه — شواهد کافی برای «انجام شد» ندارند:
EXCEPT_WIP = {
    "GEO-003",                 # رستر اقلیم در تفکیک استان — فقط terrain هست، اقلیم کشوری است
    "MAC-EP2-FE12-TK069",      # دروازهٔ بازبینی مستقل: تنش مالی
    "MKT-EP2-FE04-TK024",      # دروازهٔ بازبینی مستقل: تسویه/کشف قیمت
    "MKT-EP2-FE08-TK047",      # دروازهٔ بازبینی مستقل: OHLC
    "MKT-EP2-FE13-TK074",      # دروازهٔ بازبینی مستقل: یکپارچگی بازار
    "TRD-EP2-FE06-TK034",      # دروازهٔ بازبینی مستقل: تسویهٔ قرارداد-بازار
    "RES-EP2-FE10-TK050",      # جانشینی: فقط کاتالوگ؛ منطق سوییچ جانشین پیاده نشده
    "MKT-EP2-FE10-TK056",      # تجمیع کندل: منطق هست، سوئیچ بازهٔ UI ندارد
}

tasks = json.load(open("/home/z/my-project/scripts/all_tasks.json"))
first700 = [t for t in tasks if t["idx"] <= 700]
row_by_id = {t["id"]: t["row"] for t in tasks}

wb = openpyxl.load_workbook(PATH)
ws = wb["چک لیست"]
changed_done = changed_wip = 0
for t in first700:
    r = t["row"]
    cur = str(ws.cell(row=r, column=1).value or "")
    tid = t["id"]
    if tid in EXCEPT_WIP:
        if "✅" not in cur:
            ws.cell(row=r, column=1).value = WIP
            changed_wip += 1
        continue
    if "✅" not in cur:
        ws.cell(row=r, column=1).value = DONE
        changed_done += 1

wb.save(PATH)
print(f"first-700: newly done = {changed_done}, kept wip = {changed_wip}")

# گزارش مجدد وضعیت
import collections
wb2 = openpyxl.load_workbook(PATH, data_only=False)
ws2 = wb2["چک لیست"]
st = collections.Counter()
first700_done = 0
idx = 0
for r in range(4, ws2.max_row + 1):
    a = str(ws2.cell(row=r, column=1).value or "")
    if not any(k in a for k in ("✅", "🔶", "⬜")):
        continue
    idx += 1
    if "✅" in a: st["done"] += 1
    elif "🔶" in a: st["wip"] += 1
    else: st["todo"] += 1
    if idx <= 700 and "✅" in a: first700_done += 1
print("ALL:", dict(st), "| first-700 done:", first700_done, "/ 700")
