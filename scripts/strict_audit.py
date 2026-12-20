# -*- coding: utf-8 -*-
# ─── بازبینی سخت‌گیرانهٔ چک‌لیست ۲۰۳۸ وظیفه بر اساس شواهد کد v0.1 ───
# قواعد: فقط چیزی ✅ می‌ماند که در کد واقعاً پیاده‌سازی شده باشد.
import json, re, warnings, sys
warnings.filterwarnings('ignore')
import openpyxl

DONE = "✅ انجام شد"
WIP = "🔶 در حال انجام"
TODO = "⬜ شروع نشده"

tasks = json.load(open('/home/z/my-project/scripts/tasks.json'))

# ─── ۱) وظایف M0 (فرایند طراحی/معماری/جغرافیا/سناریو/کشور/زمان) — داوری تک‌به‌تک ───
M0 = {
    # GOV-001..012: فاز طراحی کامل شد (سند طراحی v3.0 + رجیسترها به‌صورت شیت‌های WBS)
    **{f"GOV-{i:03d}": DONE for i in range(1, 13)},
    # DSN-PR01..40: ۴۰ پرامپت طراحی در سند v3.0
    **{f"DSN-PR{i:02d}": DONE for i in range(1, 41)},
    # ARC — معماری
    "ARC-001": DONE,   # جداسازی موتور/UI + docs/DESIGN.md
    "ARC-002": WIP,    # پلتفرم وب انتخاب شد؛ سند بودجهٔ سخت‌افزاری نداریم
    "ARC-003": WIP,    # Next.js/React/Tailwind انتخاب شد؛ ماتریس امتیازی مکتوب نه
    "ARC-004": WIP,    # قراردادهای advanceDay/monthlyUpdate هست؛ event bus نه
    "ARC-005": DONE,   # mulberry32 قطعی + rngState + seed
    "ARC-006": DONE,   # GameState فروشگاه واحد حالت
    "ARC-007": WIP,    # saveVersion + migrate هست؛ برنامهٔ نسخه‌بندی رسمی نه
    "ARC-008": TODO,   # ذخیرهٔ خودکار/بکاپ/رفع کرش — فقط ذخیرهٔ دستی
    "ARC-009": WIP,    # perfMs اندازه‌گیری می‌شود؛ تخصیص بودجهٔ فریم نه
    "ARC-010": TODO,   # مشخصات observability نداریم
    "ARC-011": WIP,    # selftest = رانر قطعی + ناورداها (در حد اسکلت)
    "ARC-012": WIP,    # اسکریپت CI مرجع هست ولی در گیت‌هاب فعال نیست (محدودیت توکن)
    "ARC-013": TODO,   # چارچوب provenance داده نداریم
    "ARC-014": TODO,   # تصمیم‌های modding/بومی‌سازی مکتوب نه
    "ARC-015": TODO,   # بستهٔ ADR نداریم
    # GEO — جغرافیا و نقشه
    "GEO-001": DONE,   # دادهٔ Natural Earth واقعی (۱۷۳ کشور)
    "GEO-002": DONE,   # buildProvinces با شناسهٔ پایدار
    "GEO-003": WIP,    # terrain در سطح استان (enum)؛ رستری نه
    "GEO-004": DONE,   # رندر SVG پایه
    "GEO-005": WIP,    # pan/zoom پیوسته هست؛ LOD شهرها نه
    "GEO-006": TODO,   # سطح خیابانی — به تعویق افتاده
    "GEO-007": WIP,    # ۶ حالت نقشه (اورلی)؛ چارچوب فیلتر عمومی نه
    "GEO-008": WIP,    # برچسب/راهنما + colorblind؛ استایل مناقشه‌شده نه
    "GEO-009": WIP,    # رنگ کنترل سیاسی/اشغال؛ معناشناسی کامل مرز نه
    "GEO-010": TODO,   # مجموعه‌آزمون اعتبارسنجی دادهٔ نقشه نداریم
    "GEO-011": WIP,    # LANDLOCKED پوشش داده شد؛ محصور/جزیره/برون‌بوم کامل نه
    "GEO-012": DONE,   # انتخاب/درگ/زوم — در مرورگر تأیید شد
    "GEO-013": TODO,   # پروفایل عملکرد نقشه در برابر بودجهٔ فریم نه
    "GEO-014": WIP,    # بازبینی بصری با اسکرین‌شات انجام شد؛ راهنمای سبک رسمی نه
    # SCN — سناریو
    "SCN-001": WIP,    # اسکیمای ضمنی در data.ts؛ اسکیمای مستقل نه
    "SCN-002": DONE,   # سناریوی ۲۰۲۵ با ۱۷۳ کشور ساخته شد
    "SCN-003": TODO,   # فیلدهای provenance/اطمینان داده نه
    "SCN-004": WIP,    # selftest محدوده‌ها را چک می‌کند؛ موتور قواعد اعتبارسنجی نه
    "SCN-005": DONE,   # قابلیت انتخاب کشور (فیلتر قدرت‌ها + همه)
    "SCN-006": WIP,    # متادیتا در هدر UI؛ مرورگر سناریو نه
    "SCN-007": TODO,   # خط تولید import/validate/freeze نه
    "SCN-008": WIP,    # مقادیر پیش‌فرض برای دادهٔ غایب در buildProvinces
    "SCN-009": TODO,   # بستهٔ شواهد اعتبارسنجی نه
    # CTR — مدل کشور
    "CTR-001": DONE,   # اسکیمای Country با چرخهٔ حیات
    "CTR-002": WIP,    # حکومت تا حدی جدا (govt/Politics)؛ نه کاملاً
    "CTR-003": WIP,    # تجمیع حساب‌های ملی ساده
    "CTR-004": WIP,    # ظرفیت دولتی (tax/stability) ساده
    "CTR-005": WIP,    # شاخص‌های توسعه (gdpPc/literacy/...) ساده
    "CTR-006": WIP,    # ماندگاری تغییر حکومت هست؛ قواعد کامل نه
    "CTR-007": WIP,    # AI با همان موتور اجرا می‌شود (selftest)؛ ممیزی رسمی نه
    "CTR-008": WIP,    # CountryCard/داشبورد ساده
    "CTR-009": TODO,   # تست‌های لبهٔ چرخهٔ حیات نه
    # TIM — زمان
    "TIM-001": DONE,   # ساعت شبیه‌سازی: توقف + ۳ سرعت
    "TIM-002": WIP,    # زمان‌بند روزانه/ماهانه با ترتیب ثابت؛ کلاس‌های فرکانس کامل نه
    "TIM-003": WIP,    # توقف خودکار روی بحران‌های بحرانی (autoPauseCritical)
    "TIM-004": TODO,   # مجموعهٔ لبه‌های زمانی نه
    "TIM-005": DONE,   # seed + rngState + تکرارپذیری ذخیره
    "TIM-006": WIP,    # قرارداد دادهٔ UI (TopBar) ساده
    "TIM-007": TODO,   # مستندسازی سیستم زمان نه
}

# ─── ۲) داوری ویژگی‌ها (feature-level) بر اساس شواهد کد ───
# full = پیاده‌سازی واقعی و اختصاصی | partial = نسخهٔ ساده‌شده | none = غایب
F = {
    # POP (PopStruct: young/adult/old, birth/death, literacy, urban, labor, gini, poverty, migration, refugees)
    "POP-EP2-FE01":"partial","POP-EP2-FE02":"partial","POP-EP2-FE03":"partial","POP-EP2-FE04":"partial",
    "POP-EP2-FE05":"partial","POP-EP2-FE06":"partial","POP-EP2-FE07":"partial","POP-EP2-FE08":"none",
    "POP-EP2-FE09":"none","POP-EP2-FE10":"partial","POP-EP2-FE11":"partial","POP-EP2-FE12":"partial",
    "POP-EP2-FE13":"partial","POP-EP2-FE14":"partial","POP-EP2-FE15":"partial","POP-EP2-FE16":"partial",
    "POP-EP2-FE17":"none","POP-EP2-FE18":"none","POP-EP2-FE19":"none","POP-EP2-FE20":"partial",
    "POP-EP2-FE21":"partial","POP-EP2-FE22":"none","POP-EP3-FE04":"none",
    # RES (ResDeposits + استخراج + ذخیرهٔ راهبردی + اکتشاف)
    "RES-EP2-FE01":"partial","RES-EP2-FE02":"partial","RES-EP2-FE03":"partial","RES-EP2-FE04":"partial",
    "RES-EP2-FE05":"partial","RES-EP2-FE06":"partial","RES-EP2-FE07":"partial","RES-EP2-FE08":"none",
    "RES-EP2-FE09":"partial","RES-EP2-FE10":"none","RES-EP2-FE11":"partial","RES-EP2-FE12":"partial",
    "RES-EP2-FE13":"partial",
    # AGR (farmland, agrProd, food commodity, drought, forest)
    "AGR-EP2-FE01":"partial","AGR-EP2-FE02":"partial","AGR-EP2-FE03":"none","AGR-EP2-FE04":"none",
    "AGR-EP2-FE05":"partial","AGR-EP2-FE06":"none","AGR-EP2-FE07":"partial","AGR-EP2-FE08":"none",
    "AGR-EP2-FE09":"partial","AGR-EP2-FE10":"none","AGR-EP2-FE11":"partial","AGR-EP2-FE12":"none",
    "AGR-EP2-FE13":"partial","AGR-EP2-FE14":"partial",
    # IND (CHAINS: OIL_REF/STEEL/CHEM/ELEC/FOOD_PROC/DEF, capacityUtil, indProd)
    "IND-EP2-FE01":"partial","IND-EP2-FE02":"partial","IND-EP2-FE03":"partial","IND-EP2-FE04":"partial",
    "IND-EP2-FE05":"none","IND-EP2-FE06":"none","IND-EP2-FE07":"none","IND-EP2-FE08":"none",
    "IND-EP2-FE09":"partial","IND-EP2-FE10":"none","IND-EP2-FE11":"partial","IND-EP2-FE12":"partial",
    "IND-EP2-FE13":"none","IND-EP4-FE11":"partial",
    # MAC (Macro کامل: cpi, cycle, cbRate, moneyPrint, fx, budgetPlan, autoStabilizer)
    "MAC-EP2-FE01":"partial","MAC-EP2-FE02":"partial","MAC-EP2-FE03":"partial","MAC-EP2-FE04":"partial",
    "MAC-EP2-FE05":"partial","MAC-EP2-FE06":"partial","MAC-EP2-FE07":"partial","MAC-EP2-FE08":"partial",
    "MAC-EP2-FE09":"partial","MAC-EP2-FE10":"partial","MAC-EP2-FE11":"partial","MAC-EP2-FE12":"partial",
    "MAC-EP2-FE13":"partial","MAC-EP2-FE14":"partial","MAC-EP2-FE15":"none","MAC-EP2-FE16":"partial",
    "MAC-EP2-FE17":"partial","MAC-EP2-FE18":"partial","MAC-EP2-FE19":"partial","MAC-EP2-FE20":"partial",
    "MAC-EP2-FE21":"partial","MAC-EP3-FE21":"partial",
    # MKT (بازار ۶ کالا + OHLC واقعی + نمودار شمعی + دفتر تراکنش + کالیبراسیون)
    "MKT-EP2-FE01":"full","MKT-EP2-FE02":"partial","MKT-EP2-FE03":"partial","MKT-EP2-FE04":"partial",
    "MKT-EP2-FE05":"none","MKT-EP2-FE06":"partial","MKT-EP2-FE07":"none","MKT-EP2-FE08":"full",
    "MKT-EP2-FE09":"partial","MKT-EP2-FE10":"partial","MKT-EP2-FE11":"partial","MKT-EP2-FE12":"partial",
    "MKT-EP2-FE13":"partial","MKT-EP2-FE14":"full","MKT-EP2-FE15":"partial","MKT-EP2-FE16":"partial",
    "MKT-EP2-FE17":"none",
    # TRD (مذاکرهٔ چند دور + ارزیابی/پیشنهاد متقابل + UI + قرارداد)
    "TRD-EP2-FE01":"full","TRD-EP2-FE02":"full","TRD-EP2-FE03":"partial","TRD-EP2-FE04":"none",
    "TRD-EP2-FE05":"partial","TRD-EP2-FE06":"none","TRD-EP2-FE07":"none","TRD-EP2-FE08":"partial",
    "TRD-EP2-FE09":"full","TRD-EP2-FE10":"partial","TRD-EP3-FE01":"partial","TRD-EP3-FE05":"none",
    "TRD-EP3-FE10":"partial","TRD-EP4-FE04":"none",
    # ELE (runElection + احزاب + ۳ نظام انتخاباتی + کابینه + لایحه)
    "ELE-EP3-FE01":"partial","ELE-EP3-FE02":"partial","ELE-EP3-FE03":"none","ELE-EP3-FE04":"partial",
    "ELE-EP3-FE05":"partial","ELE-EP3-FE06":"partial","ELE-EP3-FE07":"partial","ELE-EP3-FE08":"partial",
    "ELE-EP3-FE09":"partial","ELE-EP3-FE10":"partial","ELE-EP3-FE11":"partial","ELE-EP3-FE12":"none",
    "ELE-EP3-FE13":"partial",
    # LAW (سیاست‌ها + مشروعیت + اعتراض + کودتا + وضعیت اضطراری + قضات)
    "LAW-EP3-FE01":"partial","LAW-EP3-FE02":"partial","LAW-EP3-FE03":"none","LAW-EP3-FE04":"partial",
    "LAW-EP3-FE05":"partial","LAW-EP3-FE06":"partial","LAW-EP3-FE07":"partial","LAW-EP3-FE08":"full",
    "LAW-EP3-FE09":"partial","LAW-EP3-FE10":"partial","LAW-EP3-FE11":"none","LAW-EP4-FE07":"partial",
    "LAW-EP4-FE08":"partial",
    # DIP (روابط + ۷ نوع معاهده + casusBelli + تحریم)
    "DIP-EP3-FE01":"full","DIP-EP3-FE02":"partial","DIP-EP3-FE03":"partial","DIP-EP3-FE04":"full",
    "DIP-EP3-FE05":"partial","DIP-EP3-FE06":"partial","DIP-EP3-FE07":"none","DIP-EP3-FE08":"none",
    "DIP-EP3-FE09":"partial","DIP-EP3-FE10":"full","DIP-EP3-FE11":"partial","DIP-EP4-FE10":"partial",
    "DIP-EP5-FE02":"none",
    # ORG (سازمان‌ها + رأی‌گیری ۳ گونه + قطعنامه + تحریم دسته‌جمعی)
    "ORG-EP3-FE01":"partial","ORG-EP3-FE02":"partial","ORG-EP3-FE03":"partial","ORG-EP3-FE04":"partial",
    "ORG-EP3-FE05":"partial","ORG-EP3-FE06":"partial","ORG-EP3-FE07":"none","ORG-EP3-FE08":"partial",
    "ORG-EP3-FE09":"none","ORG-EP4-FE07":"none",
    # MIL (نیروی ۳ شاخه + آمادگی + تجهیزات + دکترین ۴گانه + فرماندهان + انبار)
    "MIL-EP4-FE01":"partial","MIL-EP4-FE02":"partial","MIL-EP4-FE03":"partial","MIL-EP4-FE04":"partial",
    "MIL-EP4-FE05":"partial","MIL-EP4-FE06":"partial","MIL-EP4-FE07":"partial","MIL-EP4-FE08":"partial",
    "MIL-EP4-FE09":"full","MIL-EP4-FE10":"partial","MIL-EP4-FE11":"partial","MIL-EP4-FE12":"partial",
    "MIL-EP5-FE09":"partial","MIL-EP5-FE12":"partial",
    # WAR (جبهه‌ها + تلفات + خستگی + اهداف جنگ + محاصره + صف فرمان با تأخیر)
    "WAR-EP4-FE01":"full","WAR-EP4-FE02":"none","WAR-EP4-FE03":"partial","WAR-EP4-FE04":"full",
    "WAR-EP4-FE05":"full","WAR-EP4-FE06":"full","WAR-EP4-FE07":"full","WAR-EP4-FE08":"partial",
    "WAR-EP4-FE09":"none","WAR-EP4-FE10":"partial","WAR-EP4-FE11":"partial","WAR-EP4-FE12":"partial",
    "WAR-EP4-FE13":"full","WAR-EP4-FE14":"full","WAR-EP4-FE15":"partial","WAR-EP4-FE16":"partial",
    "WAR-EP4-FE17":"partial","WAR-EP5-FE03":"partial",
    # LOG (گلوگاه‌ها + محاصره + محصور در خشکی)
    "LOG-EP4-FE01":"none","LOG-EP4-FE02":"none","LOG-EP4-FE03":"none","LOG-EP4-FE04":"none",
    "LOG-EP4-FE05":"none","LOG-EP4-FE06":"partial","LOG-EP4-FE07":"none","LOG-EP4-FE08":"full",
    "LOG-EP4-FE09":"full","LOG-EP4-FE10":"partial","LOG-EP4-FE11":"full",
    # URB (پروژه‌ها + نگهداشت + govComp استان)
    "URB-EP4-FE01":"partial","URB-EP4-FE02":"full","URB-EP4-FE03":"partial","URB-EP4-FE04":"none",
    "URB-EP4-FE05":"none","URB-EP4-FE06":"partial","URB-EP4-FE07":"none","URB-EP4-FE08":"none",
    "URB-EP4-FE09":"partial","URB-EP4-FE10":"none",
    # ENV (بلایا ۶گانه + co2/دما + آلودگی/آب/جنگل)
    "ENV-EP5-FE01":"partial","ENV-EP5-FE02":"none","ENV-EP5-FE03":"full","ENV-EP5-FE04":"partial",
    "ENV-EP5-FE05":"none","ENV-EP5-FE06":"none","ENV-EP5-FE07":"partial","ENV-EP5-FE08":"partial",
    "ENV-EP5-FE09":"partial","ENV-EP5-FE10":"partial","ENV-EP5-FE11":"none",
    # TEC (دامنه‌ها + سطح ۱..۱۰ + بودجهٔ پژوهش + نفوذ + داشبورد)
    "TEC-EP5-FE01":"full","TEC-EP5-FE02":"full","TEC-EP5-FE03":"full","TEC-EP5-FE04":"none",
    "TEC-EP5-FE05":"partial","TEC-EP5-FE06":"partial","TEC-EP5-FE07":"partial","TEC-EP5-FE08":"partial",
    "TEC-EP5-FE09":"full","TEC-EP8-FE08":"partial",
    # AIF (شخصیت ۴بعدی + aiMonthly/aiMilitaryMonthly)
    "AIF-EP5-FE01":"partial","AIF-EP5-FE02":"full","AIF-EP5-FE03":"none","AIF-EP5-FE04":"partial",
    "AIF-EP5-FE05":"none","AIF-EP5-FE06":"none","AIF-EP5-FE07":"partial","AIF-EP5-FE08":"partial",
    "AIF-EP5-FE09":"partial","AIF-EP5-FE10":"partial","AIF-EP5-FE11":"partial","AIF-EP5-FE12":"partial",
    "AIF-EP5-FE13":"partial","AIF-EP5-FE14":"none","AIF-EP6-FE13":"partial",
    # EVT (زنجیرهٔ علّی + تصمیم بازیکن + اعلان‌ها + خبر)
    "EVT-EP5-FE01":"partial","EVT-EP5-FE02":"partial","EVT-EP5-FE03":"full","EVT-EP5-FE04":"partial",
    "EVT-EP5-FE05":"full","EVT-EP5-FE06":"partial","EVT-EP5-FE07":"partial","EVT-EP5-FE08":"partial",
    "EVT-EP5-FE09":"full","EVT-EP6-FE05":"partial","EVT-EP6-FE09":"partial","EVT-EP7-FE08":"partial",
    # INT (جاسوس/سایبر/ماهواره/همکاری + دید ۰..۳ + ضدجاسوسی + پنل)
    "INT-EP5-FE01":"full","INT-EP5-FE02":"partial","INT-EP5-FE03":"none","INT-EP5-FE04":"full",
    "INT-EP5-FE05":"full","INT-EP5-FE06":"partial","INT-EP5-FE07":"partial","INT-EP6-FE07":"partial",
    # GOV features (حکومت/قانون اساسی/کابینه/قضا)
    "GOV-EP3-FE01":"partial","GOV-EP3-FE02":"partial","GOV-EP3-FE03":"partial","GOV-EP3-FE04":"partial",
    "GOV-EP3-FE05":"none","GOV-EP3-FE06":"partial","GOV-EP3-FE07":"partial","GOV-EP3-FE08":"none",
    "GOV-EP3-FE09":"partial","GOV-EP3-FE10":"partial","GOV-EP3-FE21":"partial",
    # UIF (پوستهٔ نقشه‌محور + پنل‌ها + نمودار + دسترس‌پذیری + تنظیمات)
    "UIF-EP6-FE01":"full","UIF-EP6-FE02":"partial","UIF-EP6-FE03":"full","UIF-EP6-FE04":"partial",
    "UIF-EP6-FE05":"full","UIF-EP6-FE06":"full","UIF-EP6-FE07":"partial","UIF-EP6-FE08":"partial",
    "UIF-EP6-FE09":"partial","UIF-EP6-FE10":"full","UIF-EP6-FE11":"partial","UIF-EP6-FE12":"partial",
    "UIF-EP6-FE13":"partial","UIF-EP6-FE14":"none","UIF-EP6-FE13A":"partial",
    # SAV (ذخیره/بارگذاری + نسخه + مهاجرت + ادامهٔ بازی)
    "SAV-EP7-FE01":"partial","SAV-EP7-FE02":"partial","SAV-EP7-FE03":"partial","SAV-EP7-FE04":"none",
    "SAV-EP7-FE05":"none","SAV-EP7-FE06":"full","EVT-EP7-FE08x":"partial",
    # PRF (perfMs + perfOverlay)
    "PRF-EP7-FE01":"partial","PRF-EP7-FE02":"partial","PRF-EP7-FE03":"none","PRF-EP7-FE04":"partial",
    "PRF-EP7-FE05":"none",
    # BAL (آزمایشگاه selftest: ۵ کشور × ۲۰ سال + ناوردا)
    "BAL-EP8-FE01":"full","BAL-EP8-FE02":"partial","BAL-EP8-FE03":"partial","BAL-EP8-FE04":"partial",
    "BAL-EP8-FE05":"partial","BAL-EP8-FE06":"none","BAL-EP8-FE07":"partial","BAL-EP8-FE08":"none",
    "BAL-EP8-FE09":"none","BAL-EP8-FE10":"partial",
    # REL (selftest + tsc + این بازبینی)
    "REL-EP8-FE01":"partial","REL-EP8-FE02":"full","REL-EP8-FE03":"none","REL-EP8-FE04":"none",
    "REL-EP8-FE05":"partial","REL-EP8-FE06":"full","REL-EP8-FE07":"none","REL-EP8-FE08":"partial",
    "REL-EP8-FE09":"partial",
}

# نگاشت نوع وظیفه (از عنوان) → نقش
def tk_kind(title):
    t = str(title)
    if "data model" in t or "data feed" in t: return "dm"
    if "core rules" in t or "implementation build" in t or "metrics & thresholds" in t: return "cr"
    if "failure paths" in t or "edge cases" in t: return "ec"
    if "country AI decision" in t: return "ai"
    if "UI panel" in t or "UI " in t or "feeds & explanations" in t: return "ui"
    if "automated test" in t or "test suite" in t: return "ts"
    return None

# قواعد سخت‌گیرانهٔ هر نوع وظیفه بر اساس پایهٔ ویژگی
GRADE = {
    "full":   {"dm": DONE, "cr": DONE, "ec": WIP,  "ai": WIP,  "ui": DONE, "ts": TODO},
    "partial":{"dm": WIP,  "cr": WIP,  "ec": TODO, "ai": TODO, "ui": WIP,  "ts": TODO},
    "none":   {"dm": TODO, "cr": TODO, "ec": TODO, "ai": TODO, "ui": TODO, "ts": TODO},
}

def grade_task(t):
    tid = str(t['id'])
    title = str(t['title'])
    if tid in M0:
        return M0[tid]
    m = re.match(r'([A-Z]+)-(EP\d+)-(FE\d+)-', tid)
    if m:
        fkey = f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
        base = F.get(fkey)
        if base is None:
            return TODO  # ویژگی ناشناخته → محتاطانه: شروع‌نشده
        k = tk_kind(title)
        if k is None:
            # وظایف یکپارچه‌سازی "Integrate X ↔ Y" در خود عنوان
            return WIP if base != "none" else TODO
        return GRADE[base][k]
    return TODO  # هر چیز ناشناختهٔ دیگر

# ─── ۳) اعمال روی اکسل ───
wb = openpyxl.load_workbook('/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx')
ws = wb['چک لیست']
counts = {DONE: 0, WIP: 0, TODO: 0}
changes = 0
unknown = []
for t in tasks:
    g = grade_task(t)
    counts[g] += 1
    cell = ws.cell(row=t['row'], column=1)
    if cell.value != g:
        changes += 1
    cell.value = g

wb.save('/home/z/my-project/download/GrandStrategy_WBS_Tracker_Complete.xlsx')
total = sum(counts.values())
print(f"audited tasks: {total}")
print(f"  ✅ done:    {counts[DONE]}  ({100*counts[DONE]/total:.1f}%)")
print(f"  🔶 partial: {counts[WIP]}  ({100*counts[WIP]/total:.1f}%)")
print(f"  ⬜ todo:    {counts[TODO]}  ({100*counts[TODO]/total:.1f}%)")
print(f"cells changed: {changes}")
