# -*- coding: utf-8 -*-
"""به‌روزرسانی چک‌لیست WBS پس از ساخت نمونهٔ اولیهٔ وب (v0.1).

✅ انجام شد: GOV-004 (تصمیم پلتفرم/زبان)، GOV-011 (مجوز پیاده‌سازی)، TIM-001 (ساعت/توقف/سرعت)
🔶 در حال انجام: پیاده‌سازی سادهٔ v0.1 در پیش‌نمایش وب + یادداشت
+ ثبت DEC-023/024 در شیت تصمیمات
"""
from openpyxl import load_workbook

PATH = "/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx"
CHK = "چک لیست"
S_DONE = "✅ انجام شد"
S_PRO = "🔶 در حال انجام"
NOTE = "پیاده‌سازی اولیه در نمونهٔ وب v0.1 (پیش‌نمایش)"

DONE = ["GOV-004", "GOV-011", "TIM-001"]

IN_PROG = [
    # بنیان‌ها
    "ARC-002", "ARC-007", "ARC-008",
    "GEO-004", "GEO-007", "GEO-012",
    "CTR-001", "TIM-002", "TIM-006",
    # اقتصاد M2 — مالیات
    "MAC-EP2-FE04-TK019", "MAC-EP2-FE04-TK020", "MAC-EP2-FE04-TK023",
    # بودجهٔ ماهانه
    "MAC-EP2-FE06-TK031", "MAC-EP2-FE06-TK032",
    # صادرات منابع
    "RES-EP2-FE12-TK060", "RES-EP2-FE12-TK062",
    # محبوبیت/مشروعیت
    "LAW-EP3-FE05-TK025", "LAW-EP3-FE05-TK026", "LAW-EP3-FE05-TK029",
    # کودتا
    "LAW-EP3-FE08-TK042", "LAW-EP3-FE08-TK043",
    # روابط دیپلماتیک
    "DIP-EP3-FE01-TK001", "DIP-EP3-FE01-TK002", "DIP-EP3-FE01-TK005",
    # اقدامات دیپلماتیک
    "DIP-EP3-FE03-TK012", "DIP-EP3-FE03-TK013", "DIP-EP3-FE03-TK016",
    # انتخابات
    "ELE-EP3-FE13-TK071",
    # نظامی — نیرو و بسیج
    "MIL-EP4-FE01-TK001", "MIL-EP4-FE01-TK002", "MIL-EP4-FE01-TK005",
    "MIL-EP4-FE03-TK013", "MIL-EP4-FE03-TK014", "MIL-EP4-FE03-TK017",
    # جنگ — چرخهٔ حیات و صلح
    "WAR-EP4-FE01-TK001", "WAR-EP4-FE01-TK002", "WAR-EP4-FE01-TK005",
    "WAR-EP4-FE13-TK071", "WAR-EP4-FE13-TK072", "WAR-EP4-FE13-TK075",
    # رویداد و اخبار
    "EVT-EP5-FE01-TK001", "EVT-EP5-FE01-TK002", "EVT-EP5-FE01-TK005",
    "EVT-EP5-FE06-TK030", "EVT-EP5-FE06-TK031", "EVT-EP5-FE06-TK033",
    # UI — کنترل زمان و نمودارها
    "UIF-EP6-FE10-TK037", "UIF-EP6-FE10-TK038",
    # ذخیره/بارگذاری
    "SAV-EP7-FE01-TK001", "SAV-EP7-FE01-TK002",
]

def main():
    wb = load_workbook(PATH)
    ws = wb[CHK]
    done_ids = set(DONE); prog_ids = set(IN_PROG)
    upd_done = upd_prog = 0
    for r in range(4, ws.max_row + 1):
        tid = ws.cell(row=r, column=2).value
        if not tid: continue
        tid = str(tid)
        if tid in done_ids:
            ws.cell(row=r, column=1).value = S_DONE
            ws.cell(row=r, column=8).value = "تأیید شد ۱۴۰۵/۱۰/۲۹ — " + (
                "مجوز پیاده‌سازی توسط مالک صادر شد؛ ساخت نمونهٔ وب آغاز شد" if tid == "GOV-011" else
                "پلتفرم: وب (پیش‌نمایش Next.js)؛ زبان UI: فارسی" if tid == "GOV-004" else
                "ساعت پیوستهٔ روزانه با توقف و ۳ سرعت در نمونهٔ وب فعال است")
            upd_done += 1
        elif tid in prog_ids:
            ws.cell(row=r, column=1).value = S_PRO
            ws.cell(row=r, column=8).value = NOTE
            upd_prog += 1
    print(f"checklist: done={upd_done} in-progress={upd_prog}")

    # ثبت تصمیمات جدید (ستون‌ها: B=ID, C=Decision, D=Status, E=Source, F=Affected, G=Veto point)
    ws = wb["06_Decisions"]
    last = max(r for r in range(4, ws.max_row + 1) if ws.cell(row=r, column=2).value)
    decs = [
        ("DEC-023", "GOV-011 مجوز پیاده‌سازی صادر شد: مالک پروژه دستور ساخت بازی را طبق چک‌لیست داد؛ فاز پیاده‌سازی آغاز شد.",
         "approved", "پیام کاربر ۲۰۲۵-۱۲-۲۰", "GOV-011; همهٔ وظایف M1-M8", "GOV-011 checkpoint"),
        ("DEC-024", "پلتفرم نمونهٔ اولیه: وب (Next.js 16 + React 19) با نقشهٔ SVG واقعی Natural Earth (۱۷۳ کشور) و UI فارسی RTL؛ پلتفرم نهایی (دسکتاپ) همچنان OPEN-006 است.",
         "approved", "ساخت نمونهٔ v0.1", "GOV-004; ARC-002; GEO-004", "ARC-002 checkpoint"),
    ]
    for i, (did, title, status, src, aff, veto) in enumerate(decs):
        r = last + 1 + i
        ws.cell(row=r, column=2).value = did
        ws.cell(row=r, column=3).value = title
        ws.cell(row=r, column=4).value = status
        ws.cell(row=r, column=5).value = src
        ws.cell(row=r, column=6).value = aff
        ws.cell(row=r, column=7).value = veto
    print("decisions added: DEC-023, DEC-024")

    wb.save(PATH)
    print("saved")

if __name__ == "__main__":
    main()
