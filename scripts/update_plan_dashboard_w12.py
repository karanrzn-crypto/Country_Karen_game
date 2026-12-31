#!/usr/bin/env python3
# update_plan_dashboard_w12.py — P05 wave 12 registration (CHG-039):
# REBUILD_PLAN top-table progress 942/2705=34.8% -> 943/2705=34.9%, the P05
# phase row 38/94 -> 39/94 with wave 12 prepended, the new wave-12 session
# section before the strict-review session section, the next-step section,
# and BOTH status-dashboard.html copies (root + game/docs) to 943 / 39/94 /
# wave 12.
from pathlib import Path

PLAN = Path("/home/z/my-project/game/docs/REBUILD_PLAN.md")
DASH_A = Path("/home/z/my-project/docs/status-dashboard.html")
DASH_B = Path("/home/z/my-project/game/docs/status-dashboard.html")

plan = PLAN.read_text(encoding="utf-8")

# ── 1. top-table progress cell ──
old = "پیشرفت: **۹۴۲/۲۷۰۵ وظیفه = ۳۴٫۸٪**"
new = "پیشرفت: **۹۴۳/۲۷۰۵ وظیفه = ۳۴٫۹٪**"
assert plan.count(old) == 1, f"top-table cell: {plan.count(old)}"
plan = plan.replace(old, new)

# ── 2. P05 phase row: 38/94 -> 39/94 with wave 12 prepended ──
old = "🔶 ۳۸/۹۴ — **موج ۱۱ (فایل پارامتر تنظیم نقشه"
new = ("🔶 ۳۹/۹۴ — **موج ۱۲ (آداپتور MapLibre GL JS پشت رابط RenderMap با ۶/۶ متد و ۵ رویداد روی پورت "
       "موتورِ ساده-نما با صفر import موتوری، همگام‌سازی کامل موتور در ترتیب مرجع و اعمال مجدد رنگ‌های زنده، "
       "نگاشت کلاس زوم به باند پیوسته صرفاً از فایل تنظیم متعهد و ۳۰/۳۰ قرارداد) بسته شد**؛ "
       "**موج ۱۱ (فایل پارامتر تنظیم نقشه")
assert plan.count(old) == 1, f"P05 row prefix: {plan.count(old)}"
plan = plan.replace(old, new)

# ── 3. the wave-12 session section, inserted before the strict-review section ──
review_header = ("### کارهای این نشست (بازنگری سخت‌گیرانهٔ موج‌های ۹–۱۱ و بازیابی از پنجمین از‌دست‌رفتن درخت کار — "
                 "۱۴۰۵/۱۰/۱۱، بدون بستن وظیفهٔ تازه)")
assert plan.count(review_header) == 1, "review-session header"

wave12 = """### کارهای این نشست (موج ۱۲ فاز P05 — آداپتور MapLibre پشت رابط RenderMap — ۱۴۰۵/۱۰/۱۱، وظیفهٔ WBS-008057)

- **آداپتور MapLibre GL JS پشت رابط انتزاعی RenderMap** (`packages/render-map/src/maplibre-adapter.ts`، WBS-008057): تنها آداپتور مشخصی موتور نقشه — همهٔ **۶ متد الزامی GEO.010** (addLayer/setLayerColors/setSymbols/pick/setCamera/on) و هر **۵ رویداد RenderMap** (layer-ready/camera-changed/pick-hover/render-error/frame-stats) روی یک **پورت موتور ساده-نما و مالک پروژه** پیاده شدند (MapLibreEngine: addSource/removeSource/addStyleLayer/removeStyleLayer/setGeoJsonData/setFeatureState/jumpTo/easeTo/getCenter/getZoom/project + چهار اشتراک on*) — **صفر import از بستهٔ maplibre-gl در کل بسته**، پس هیچ نوع موتوری نمی‌تواند در امضای عمومی ظاهر شود (لبهٔ دسکتاپ در WBS-008058 نقشهٔ واقعی را با جابه‌جایی خام آرگومان به پورت می‌بندد؛ مجموعهٔ قرارداد یک موتور جعلی ضبط‌گر می‌بندد). بنیان موج ۱۰ ترکیب شد نه تکثیر: رجیستری لایه انبار واحد وضعیت، هیت‌تست خالص GEO.013 پاسخ‌دهندهٔ pick و هاب رویداد نقشه با آداپتور به‌عنوان تولیدکننده (نمای `mapEvents`؛ view-changed دنبال camera-changed و province-hovered دنبال pick-hover می‌آید). **Acceptance صددرصدی**: ۳۰/۳۰ مورد قرارداد (TC-0447)، ۱۰۰٪ متدهای RenderMap (صفر غایب — با بازتاب شمرد شد) و صفر نوع MapLibre در امضاهای عمومی (اسکن سورس + رفت‌وبرگشت JSON هر خروجی).
- **نظم همگام‌سازی موتور و مسیرهای فریمی**: addLayer کل محتوای موتور را در ترتیب مرجع (zIndex صعودی، سپس شناسه) بازسازی می‌کند — حذف از تازه‌ترین، بازافزودن به ترتیب اسنپ‌شات و **اعمال مجدد رنگ‌های زنده** (سورس تازه با feature-state خالی شروع می‌شود؛ جایگزینی هم‌شناسه طبق معناشناسی جایگزینی کاملِ رجیستری بی‌رنگ است)؛ مسیرهای فریمی افزایشی می‌مانند — یک setFeatureState به‌ازای هر به‌روزرسانی رنگ (همان پروتکل رنگ‌آمیزی دسته‌ای دروازهٔ ۳ ADR-0007) و یک setGeoJsonData به‌ازای هر جایگزینی مجموعهٔ نماد. **دوربین**: کلاس‌های زوم GEO فقط از خانوادهٔ zoom فایل تنظیم متعهد به زوم پیوسته نگاشت می‌شوند (کلاس → کران پایین باند؛ پیوسته → کلاس با نیم‌بازه‌های [min,world)/[world,regional)/[regional,province)/[province,max])؛ animateMs صفر می‌پرد و مثبت دقیقاً همان مدت نرم می‌رود؛ طول‌های جغرافیایی موتور به [-180,180) قاعین‌سازی می‌شوند (MapLibre واقعی در پن‌های طولانی lng باز‌پیچیده نگه می‌دارد) و settle فقط وقتی payload (مرکز + کلاس) عوض شود رویداد می‌دهد. **pick** خالص است نسبت به (پرس‌وجو، دوربین) — جهان صفحه‌ای کش می‌شود و فقط با جهش ساختاری یا دوربین بازسازی می‌شود؛ لایه‌های نامرئی و انواع غیرپر هرگز شرکت نمی‌کنند؛ هاور روی هویت هدف ددوپ و با settle دوربین و جهش ساختاری زیر نشانگرِ ساکن بازپرس‌وجو می‌شود.
- **ردّ‌های نوعدار و الگوهای ایزوله**: شکستی بی‌صدا وجود ندارد (قاعدهٔ ۶) — کدهای RM-LAYER-* رجیستری و RM-PICK-* برداشتن عیناً عبور می‌کنند و آداپتور خانوادهٔ RM-AD-* را می‌افزاید (EVENT-UNKNOWN-TYPE/EVENT-BAD-HANDLER/CAMERA-BAD-CENTER/CAMERA-BAD-ZOOM/CAMERA-BAD-ANIMATION/ENGINE-ERROR/BAD-FRAME-STATS)؛ شکست addLayer هم promise را با خطای کامل نوعدار رد می‌کند هم render-error می‌دهد. **آداپتورِ ردّشده**: گزینه‌های بدشکل (تلورانس منفی، باند زوم ناصعودی، موتور/رجیستری غایب) هرگز در ساخت پرتاب نمی‌کنند — هر متد داده‌ای RM-AD-BAD-CONFIG را ردّ می‌کند (recoverable نادرست) و کانال رویداد کاملاً کار می‌کند (تنها پنجرهٔ دید به ردّ‌ها). **گارد موتور**: پرتاب موتور RM-AD-ENGINE-ERROR می‌شود و addLayer بعدی وضعیت نیمه‌کاره را با همگام‌سازی کامل شفا می‌دهد. کش کاشی (WBS-008030) عمداً سیم‌کشی نشد — این آداپتور سورس‌های GeoJSON تمام‌لایه را رندر می‌کند (مسیر اثبات‌شدهٔ اسپایک) و کاشی‌بندی + مصرف کش با WBS-008058/P28 می‌آید که صاحب طرح برش است.
- **آزمون‌ها و راستی‌آزمایی**: TC-0447 (۳۰ مورد قراردادی شماره‌خورده + ۵ مورد سخت‌سازی پس از بستن — کل ۳۵ — در `packages/render-map/tests/maplibre-adapter.test.ts`؛ بستهٔ render-map اکنون ۱۰۶ آزمون در ۶ فایل) در کاتالوگ ثبت شد؛ **verify شش‌مرحله‌ای روی این ماشین سبز** — fast-test ‏۸۹۳ آزمون + ۱ صرف‌نظرشده در ۲۶۴٫۳ ثانیه (جمع‌بندی دقیق: ۸۵۸ پیش از موج ۱۲ + ۳۵ آزمون تازهٔ TC-0447 = ۸۹۳، و ۱۲۷+۱=۱۲۸ فایل) و گیت پوشش PASS (render-map ‏۹۷٫۵ خط / ۹۲٫۵ شاخه، sim-core ‏۹۱٫۴/۸۴٫۵، geo ‏۹۴٫۸/۸۴٫۲ — آداپتور خودش ۹۶٫۷/۹۲٫۴). بازبینی مستقل P05-RV-12: PASS با ۶ گروه گذر عددی مستقل — R1 شمارش متدها با بازتاب (۶/۶، صفر غایب، هاب نمایان)؛ R2 جاسوس شمارندهٔ تازه (بدون شبیه‌سازی پشته) با ۴ همگام‌سازی که پایتون هر توالی تعامل را از انواع لایه به‌تنهایی پیش‌بینی کرد (ترتیب مرجع، اعمال مجدد رنگ قاعین، جایگزینی بی‌رنگ)؛ R3 پیش‌بینی پایتونی باند‌ها/لبه‌ها از فایل تنظیم متعهد و تأیید ۷ کاوش لبهٔ settle با ددوپ payload؛ R4 ‏۶۰/۶۰ پیک تازه (۵۰ بذردار با بذر ۲۰۲۷۰۱۰۱ + ۱۰ کاوش مرزی/اولویت هدفمند) منطبق با پیاده‌سازی مجدد جدول GEO.013 در پایتون خالص (۴۷ استان/۷ نماد/۲ شهر/۴ هیچ)؛ R5 اسکن سورس پایتونی صفر import موتوری + مشاهده و رفت‌وبرگشت JSON هر پنج رویداد؛ R6 باند وارونه → ردّ کامل با موتور دست‌نخورده. دفترکار: CHG-039 (v1.29) — کل ‏۹۴۳/۲٬۷۰۵ (۳۴٫۹٪)، P05: ‏۳۹/۹۴، GEO: ‏۵۸/۷۷.

"""
plan = plan.replace(review_header, wave12 + review_header)

# ── 4. the next-step section ──
old_next = ("- **گام بعدی طبق نقشهٔ راه**: موج ۱۲ — **آداپتور MapLibre GL JS پشت رابط RenderMap** (WBS-008057، اندازهٔ L، ریسک H: پیاده‌سازی ۱۰۰٪ متدهای "
            "GEO.010 با صفر نوع MapLibre در امضاهای عمومی، قبولی ۳۰/۳۰ مجموعهٔ قرارداد، تزریق پارامترها از `map-config.json`؛ پیش‌نیازهای 008010/31/11/30 همه کامل‌اند) "
            "و در ادامه نقشهٔ پایهٔ جهان با رنگ‌آمیزی مجدد استان و کنترل دوربین (WBS-008058).")
new_next = ("- **گام بعدی طبق نقشهٔ راه**: **نقشهٔ پایهٔ جهان با رنگ‌آمیزی مجدد استان و کنترل دوربین (WBS-008058)** — مونتاژ نمای نقشهٔ پایه داخل پوستهٔ UI با "
            "بستن نقشهٔ MapLibre واقعی به پورت موتور (تزریق مقادیر `map-config.json` و آرگومان‌گردانی خام)، به‌روزرسانی رنگ ۱۰۰٪ استان‌ها در یک به‌روزرسانی "
            "م برنامه‌ریزی‌شده و پن/زوم با دو مسیر ورودی اشاره‌گر و صفحه‌کلید؛ در ادامه تصمیم نهایی موتور روی ماشین مرجع (دروازه‌های ADR-0007) و مسیر PixiJS "
            "(AUTO-053) در صورت شکست دروازه‌ها. ۲ وظیفهٔ باقی‌ماندهٔ P03 همچنان نیازمند ماشین مرجع ویندوزند.")
assert plan.count(old_next) == 1, f"next-step section: {plan.count(old_next)}"
plan = plan.replace(old_next, new_next)

PLAN.write_text(plan, encoding="utf-8")
print("REBUILD_PLAN.md updated")

# ── 5. both dashboard HTML copies ──
for dash in (DASH_A, DASH_B):
    html = dash.read_text(encoding="utf-8")
    old_task = "۹۴۲ از ۲٬۷۰۵ وظیفه"
    assert html.count(old_task) == 1, f"task count in {dash}: {html.count(old_task)}"
    html = html.replace(old_task, "۹۴۳ از ۲٬۷۰۵ وظیفه")

    old_pct = "۳۴٫۸٪"
    assert html.count(old_pct) == 2, f"percent in {dash}: {html.count(old_pct)}"
    html = html.replace(old_pct, "۳۴٫۹٪")

    old_phase = ("موج ۱۱ بسته شد: ۳۸/۹۴ (فایل پارامتر تنظیم نقشه: تک‌منبع ۱۶ پارامتر با اسکیماچک ۱۰۰٪ و ممیزی صفر "
                 "hard-code + ایزولاسیون عمیق منجمد هندسه‌ها در رجیستری لایه — ۱۳ آزمون جدید، بازبینی مستقل P05-RV-11 PASS)")
    assert html.count(old_phase) == 1, f"phase card in {dash}: {html.count(old_phase)}"
    new_phase = ("موج ۱۲ بسته شد: ۳۹/۹۴ (آداپتور MapLibre پشت RenderMap: ۶/۶ متد + ۵ رویداد روی پورت موتور ساده-نما، "
                 "صفر import موتوری، ۳۰/۳۰ قرارداد — ۳۰ آزمون جدید، بازبینی مستقل P05-RV-12 PASS)")
    html = html.replace(old_phase, new_phase)
    dash.write_text(html, encoding="utf-8")
    print(f"{dash} updated")
print("dashboards done")
