#!/usr/bin/env python3
"""dashboards_wave20.py — update BOTH status dashboards with the wave-20 numbers."""
import re

FILES = [
    "/home/z/my-project/docs/status-dashboard.html",
    "/home/z/my-project/game/docs/status-dashboard.html",
]

# --- the new wave-20 strings ---------------------------------------------------

PROGRESS_OLD = '<div class="k">پیشرفت کل نقشهٔ راه</div><div class="v info">۳۵٫۲٪</div><div class="k">۹۵۳ از ۲٬۷۰۵ وظیفه</div>'
PROGRESS_NEW = '<div class="k">پیشرفت کل نقشهٔ راه</div><div class="v info">۳۵٫۴٪</div><div class="k">۹۵۷ از ۲٬۷۰۵ وظیفه</div>'

PHASE_OLD = '<div class="k">موج ۱۹ بسته شد: ۴۹/۹۴ (گشودن زنجیرهٔ UIX با چهار وظیفهٔ P0 — استورهای view-model حالت‌نما با ۱۰۰×۱٬۰۰۰ دلتا و صفر اختلاف، قالب‌بندهای سازگار ۱۲۰/۱۲۰ + قاعدهٔ lint ضد رندر خام عدد، کاتالوگ رشتهٔ انگلیسی ۲۰/۲۰، پوستهٔ پنج‌ناحیه‌ای React 19 با ۲ اسکرین‌شات در ۱۲۸۰×۷۲۰/۱۹۲۰×۱۰۸۰ و نقشه ۷۱٫۳٪/۸۰٫۴٪ — بازبینی مستقل P05-RV-19 با ۳۵ گذر عددی)</div>'
PHASE_NEW = '<div class="k">موج ۲۰ بسته شد: ۵۳/۹۴ (زنجیرهٔ ناوبری UIX با چهار وظیفهٔ P0 — مسیریاب ناوبری ۱۷گروهه با ۲۰۰/۲۰۰ بازگردانی و صفر صفحهٔ غیرقابل‌دسترس، تشخیص کهنگی/resync با ۱۰۰/۱۰۰ شکاف، کلاینت گذرگاه فرمان با ۱۰۰/۱۰۰ fuzz مسدودشده و دقیقاً یک نتیجه، ناوبری نقشه با ≥۹۵/۱۰۰ ورودی در بودجهٔ ۱۰۰ms — بازبینی مستقل P05-RV-20 با ۳۶ گذر عددی)</div>'

P05_ROW_OLD = '🔶 ۴۹/۹۴ — موج ۱۹: گشودن زنجیرهٔ UIX (استورهای view-model، قالب‌بندها، کاتالوگ رشته، پوستهٔ ۵ناحیه‌ای)؛'
P05_ROW_NEW = '🔶 ۵۳/۹۴ — موج ۲۰: زنجیرهٔ ناوبری UIX (مسیریاب ۱۷گروهه، تشخیص کهنگی/resync، کلاینت گذرگاه فرمان، ناوبری نقشه)؛ موج ۱۹: گشودن زنجیرهٔ UIX (استورهای view-model، قالب‌بندها، کاتالوگ رشته، پوستهٔ ۵ناحیه‌ای)؛'

NEWS_ANCHOR = '<li><b>گشودن زنجیرهٔ UIX — موج ۱۹ فاز P05 (جدید):</b>'
NEWS_ITEM = (
    '<li><b>زنجیرهٔ ناوبری پوستهٔ UIX — موج ۲۰ فاز P05 (جدید):</b> چهار وظیفهٔ P0 — '
    '<b>مسیریاب ناوبری (WBS-038041):</b> روتر خالص روی کاتالوگ ۱۷گروههٔ صفحه (الزام ≥ ۱۲) با ریشهٔ نقشه، '
    'تاریخچهٔ back/forward مرورگری، ۸ نوع پنل بافتی روی شناسهٔ پایدار و ۵ ردّ تایپ‌شده — الزام: ۲۰۰ از ۲۰۰ دنبالهٔ '
    'بذردار در برابر مرجع journal مستقل و صفر گروه غیرقابل‌دسترس/حلقوی؛ <b>تشخیص کهنگی و resync (WBS-038045):</b> '
    'ناظر بر استور حالت‌نما — شکاف seq یا بازآغازی Worker ⇒ دقیقاً یک درخواست snapshot با نشانگر «دادهٔ کهنه» در '
    '۱۰۰٪ پنجره؛ restart استور را reset و اپیزود باز را تعویض می‌کند (یک پیام به‌ازای هر سیگنال) — الزام: ۱۰۰/۱۰۰ '
    'شکاف، صفر پنل کهنه پس از resync؛ <b>کلاینت گذرگاه فرمان (WBS-038046):</b> آینهٔ ساختاری پاکت ۱۰فیلدی KRN '
    'بدون import از هسته، رجیستری با اسکیمای تایپ‌شدهٔ ۱۰۰٪ (زبان ۶جور میدان)، commandId صعودی و دقیقاً یک نتیجه '
    'با قفل‌های WBS-002023 — الزام: ۱۰۰/۱۰۰ fuzz پیش از سیم مسدود؛ <b>ناوبری نقشه (WBS-038049):</b> نردبان کلاس '
    'زوم ۱..۴ روی دوربین GEO.API با مقیاس‌های باند‌سازگار، پیچش طول/مهار عرض و کلیدهای جهت‌نما/زوم — الزام: '
    '≥۹۵/۱۰۰ ورودی ≤ ۱۰۰ms و دسترسی کیبورد به جهانی/استان/شهر؛ ۲۳ آزمون جدید (TC-0457..TC-0460)، پوشش ui ‏۹۱٫۳/۸۹٫۰ '
    '(بالاتر از موج ۱۹: +۲٫۰ خط/+۵٫۷ شاخه)؛ بازبینی مستقل P05-RV-20: PASS با ۳۶ گذر عددی مستقل (اوراکل pan پایتونی '
    'تا ۱e-۹، مولد fuzz پایتونی، مرجع journal مستقل).</li>\n  ' + NEWS_ANCHOR
)

for path in FILES:
    src = open(path, encoding="utf-8").read()
    assert PROGRESS_OLD in src, f"progress card not found in {path}"
    assert PHASE_OLD in src, f"phase card not found in {path}"
    assert P05_ROW_OLD in src, f"P05 row not found in {path}"
    assert NEWS_ANCHOR in src, f"news anchor not found in {path}"
    src = src.replace(PROGRESS_OLD, PROGRESS_NEW)
    src = src.replace(PHASE_OLD, PHASE_NEW)
    src = src.replace(P05_ROW_OLD, P05_ROW_NEW)
    src = src.replace(NEWS_ANCHOR, NEWS_ITEM, 1)
    open(path, "w", encoding="utf-8").write(src)
    print(f"updated: {path}")
print("both dashboards updated")
