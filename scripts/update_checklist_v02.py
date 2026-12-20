# -*- coding: utf-8 -*-
"""به‌روزرسانی چک‌لیست پس از v0.2 (۱۴۰۵/۱۰/۳۰):
کندل‌های OHLC بازار، تحریم‌ها، تحریم جمعی، رویدادهای تصمیم بازیکن،
جنگ‌های AI، واکنش سازمان ملل، برنامهٔ هسته‌ای."""
from openpyxl import load_workbook

PATH = "/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx"
CHK = "چک لیست"
S_DONE = "✅ انجام شد"

NOW_DONE = {
    # کندل‌های بازار (MKT) — تب 📈 بازار با نمودار شمعی
    "MKT-EP2-FE10-TK053": "مدل دادهٔ کندل (Candle {o,h,l,c}) + تاریخچهٔ ۶۰ماههٔ ۴ کالا",
    "MKT-EP2-FE10-TK054": "تجمیع ماهانهٔ OHLC: ۴ زیرگام تصادفی درون ماه → کندل؛ لنگر و کران قیمت",
    "MKT-EP2-FE10-TK056": "پنل بازار: انتخاب کالا، نمودار شمعی SVG، اثر بر صادرات بازیکن",
    # تحریم‌ها (DIP)
    "DIP-EP3-FE09-TK046": "مدل دادهٔ تحریم (sanctionedBy روی هر کشور) + پیش‌تنظیم ۲۰۲۵ (ایران/روسیه/...)",
    "DIP-EP3-FE09-TK047": "قواعد تحریم: ضریب صادرات، جریمهٔ رشد، فشار محبوبیت؛ اقدام تحریم/لغو",
    "DIP-EP3-FE09-TK050": "UI تحریم: نشان نوار بالا، جعبهٔ اقتصادی، دکمه‌های کارت کشور",
    # تحریم جمعی (ORG)
    "ORG-EP3-FE06-TK032": "موج تحریم جمعی پس از تسلیح هسته‌ای (نسخهٔ ساده‌شده)",
    "ORG-EP3-FE06-TK035": "اخبار موج تحریم جمعی + شمارندهٔ تحریم در UI",
    # چرخهٔ حیات جنگ — تصمیم AI
    "WAR-EP4-FE01-TK004": "AI جنگ: اعلان جنگ مبتنی بر روابط/قدرت/منطقه + تسویهٔ صلح خودکار؛ بازدارندگی هسته‌ای",
    # حل اختلاف / سازمان ملل (ORG-FE05) — نسخهٔ سادهٔ خبری/روابطی
    "ORG-EP3-FE05-TK026": "قطعنامهٔ آتش‌بس مجمع عمومی در ماه ۱۸ جنگ + محکومیت اعلان جنگ (اثر روابط دموکراسی‌ها)",
    "ORG-EP3-FE05-TK029": "اخبار سازمان ملل در فید",
    # رویدادهای تصمیم بازیکن (EVT-FE05) — پنجرهٔ ⚡ با توقف زمان
    "EVT-EP5-FE05-TK024": "مدل دادهٔ تصمیم (Decision: عنوان/متن/گزینه‌ها/کشور درگیر)",
    "EVT-EP5-FE05-TK025": "موتور تصمیم: ۶ نوع رویداد ماهانه (۹٪)، توقف زمان تا انتخاب، اعمال اثرات چندشاخصه",
    "EVT-EP5-FE05-TK028": "پنجرهٔ تصمیم ⚡ با ۲-۳ گزینه و پیش‌نمایش پیامدها",
}

def main():
    wb = load_workbook(PATH)
    ws = wb[CHK]
    ids = set(NOW_DONE)
    upd = 0
    all_ids = set()
    for r in range(4, ws.max_row + 1):
        tid = ws.cell(row=r, column=2).value
        if not tid:
            continue
        tid = str(tid)
        all_ids.add(tid)
        if tid in ids:
            ws.cell(row=r, column=1).value = S_DONE
            ws.cell(row=r, column=8).value = "تأیید شد ۱۴۰۵/۱۰/۳۰ (v0.2) — " + NOW_DONE[tid]
            upd += 1
    print(f"marked done: {upd} / expected {len(ids)}")
    missing = ids - all_ids
    if missing:
        print("MISSING:", missing)
    wb.save(PATH)
    print("saved")

if __name__ == "__main__":
    main()
