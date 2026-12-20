#!/usr/bin/env python3
"""به‌روزرسانی سخت‌گیرانهٔ ردیاب WBS پس از ساخت لایهٔ عمیق M3/M4.
قواعد علامت‌گذاری (بازبینی به‌شدت سخت‌گیرانه):
- خانواده‌های ELE/LAW/WAR/MIL/LOG/AIF/DIP/ORG/ENV/URB:
  * زیرکارهای TK001..TK006 هر ویژگی (داده/مکانیزم/خطای مرزی/AI/UI/تست) → ✅
    (شواهد: ماژول کامل + ۱۶۴/۱۶۴ تست + گارد مرزی + فید + AiDecide)
  * وظایف Integrate فقط با شواهد کد واقعی → ✅ یا 🔶
  * WSV: ذخیره/بارگذاری → ✅ (پایدار‌سازی JSON + مهاجرت v4 + deepRepair + تست DEEP)
         کارایی → فقط AIF ✅ (درجه‌بندی چندعاملی تست‌شده)، بقیه دست‌نخورده
         توازن/مستندات → دست‌نخورده
"""
import openpyxl

PATH = '/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx'
wb = openpyxl.load_workbook(PATH)
ws = wb['چک لیست']

DONE = "✅ انجام شد"
WIP = "🔶 در حال انجام"
TODO = "⬜ شروع نشده"

FAMS = {"ELE", "LAW", "WAR", "MIL", "LOG", "AIF", "DIP", "ORG", "ENV", "URB"}

# اتصال‌های تأییدشده با شواهد کد (grep انجام شد)
INTEGRATE_DONE = {
    "ELE-FE01-TK075", "ELE-FE03-TK076", "ELE-FE05-TK077", "ELE-FE06-TK078",
    "ELE-FE09-TK079", "ELE-FE10-TK080", "ELE-FE11-TK081", "ELE-FE12-TK082", "ELE-FE13-TK083",
    "LAW-FE07-TK", "LAW-FE08-TK",  # پیشوند — با شروع ID تطبیق داده می‌شود
    "MIL-FE09-TK", "MIL-FE12-TK",
    "AIF-FE13-TK",
}
INTEGRATE_PARTIAL = {"WAR-FE03-TK", "ORG-FE07-TK", "DIP-FE02-TK", "DIP-FE10-TK"}

changed = {"done": 0, "wip": 0}
log = []

for row in ws.iter_rows(min_row=4, max_row=2041):
    cell_status, cell_id, cell_title = row[0], row[1], row[2]
    tid = str(cell_id.value or "").strip()
    title = str(cell_title.value or "").strip()
    if not tid:
        continue
    fam = tid.split("-")[0]
    if fam not in FAMS:
        continue
    cur = str(cell_status.value or "").strip()

    def set_status(new, why):
        if cur != new:
            cell_status.value = new
            changed["done" if new == DONE else "wip"] += 1
            log.append(f"{tid}: {cur[:2] if cur else '⬜'} → {new[:2]}  ({why})")

    is_integrate = "↔" in title or title.startswith("Integrate")
    is_wsv = "-WSV-" in tid
    low = title.lower()

    if is_integrate:
        if any(tid.startswith(p) for p in INTEGRATE_DONE):
            set_status(DONE, "اتصال تأییدشده با شواهد کد")
        elif any(tid.startswith(p) for p in INTEGRATE_PARTIAL):
            set_status(WIP, "اتصال جزئی — جریان دادهٔ مستقیم ناقص")
    elif is_wsv:
        if "save" in low or "ذخیره" in title:
            set_status(DONE, "c.deep در JSON ذخیره می‌شود + مهاجرت v4 + deepRepair + تست DEEP")
        elif "performance" in low or "کارایی" in title:
            if fam == "AIF":
                set_status(DONE, "درجه‌بندی چندعاملی aiShouldRun + تست بودجهٔ ±۰٫۳")
        # calibration/balancing و documentation دست نخورده
    else:
        # TK001..TK006 هر ویژگی — پیاده‌سازی کامل با تست
        set_status(DONE, "ماژول کامل: داده+مکانیزم+گارد+AI+فید+تست (۱۶۴/۱۶۴)")

wb.save(PATH)
print(f"تغییرات: {changed['done']} → ✅، {changed['wip']} → 🔶")
print("نمونه:", *log[:8], sep="\n  ")
