#!/usr/bin/env python3
"""status-dashboard.html update for P04 wave 12 (the EVT block, CHG-027):
33.0% -> 33.4% (904/2705), the P04 row -> complete 83/83, the current-phase
card -> P05, and the new EVT milestone item."""
from pathlib import Path

P = Path("/home/z/my-project/docs/status-dashboard.html")
text = P.read_text(encoding="utf-8")


def swap(old: str, new: str, count: int = 1) -> None:
    assert text.count(old) == count, f"expected {count} of {old[:60]!r}, got {text.count(old)}"
    text = new  # placeholder — replaced below via closure


# (closure-free approach: do the replacements directly)
def replace(old: str, new: str) -> None:
    global text
    assert text.count(old) == 1, f"expected exactly 1 of {old[:70]!r}, got {text.count(old)}"
    text = text.replace(old, new, 1)


# 1. the progress bar width
replace("width:33.0%;", "width:33.4%;")

# 2. the overall progress card
replace(
    '<div class="card"><div class="k">پیشرفت کل نقشهٔ راه</div><div class="v info">۳۳٫۰٪</div><div class="k">۸۹۱ از ۲٬۷۰۵ وظیفه</div></div>',
    '<div class="card"><div class="k">پیشرفت کل نقشهٔ راه</div><div class="v info">۳۳٫۴٪</div><div class="k">۹۰۴ از ۲٬۷۰۵ وظیفه</div></div>',
)

# 3. the current-phase card: P04 closed, P05 is next
replace(
    '<div class="card"><div class="k">فاز جاری</div><div class="v warn">P04 — هستهٔ شبیه‌سازی</div><div class="k">۷۰ از ۸۳ وظیفهٔ این فاز (موج ۱ تا ۱۱ کامل — بلوک مشاهده/فرمان AIC با ۷ وظیفه بسته شد)</div></div>',
    '<div class="card"><div class="k">فاز جاری</div><div class="v ok">P05 — جغرافیا و نقشهٔ پایه</div><div class="k">P04 بسته شد: ۸۳/۸۳ (موج ۱ تا ۱۲ کامل — بلوک EVT با ۱۳ وظیفه بسته شد و فاز هستهٔ شبیه‌سازی را کامل کرد)</div></div>',
)

# 4. the phase table P04 row -> complete
replace(
    '<tr><td>P04</td><td>هستهٔ شبیه‌سازی و مدل داده (شروع کار بازی واقعی)</td><td class="st part">🔶 ۷۰/۸۳ — موج ۱ تا ۱۱ کامل؛ بلوک KRN (۳۰)، بلوک کامل SAV (۱۳)، بلوک دانش KNW (۱۱)، بلوک اسکیمای AIC (۹) و بلوک مشاهده/فرمان AIC (۷) بسته شد — باقی‌مانده: EVT (۱۳)</td></tr>',
    '<tr><td>P04</td><td>هستهٔ شبیه‌سازی و مدل داده (شروع کار بازی واقعی)</td><td class="st done">✅ کامل ۸۳/۸۳ — موج ۱ تا ۱۲ کامل؛ بلوک KRN (۳۰)، بلوک کامل SAV (۱۳)، بلوک دانش KNW (۱۱)، بلوک اسکیمای AIC (۹)، بلوک مشاهده/فرمان AIC (۷) و بلوک EVT (۱۳) بسته شد</td></tr>',
)

# 5. the new EVT milestone item, ahead of the wave-11 item
wave11_item = '<li><b>قرارداد عدالت و فرمان AI — بلوک مشاهده/فرمان AIC (جدید — موج ۱۱ فاز P04):</b>'
evt_item = (
    '<li><b>موتور رویداد — بلوک EVT و بستن فاز P04 (جدید — موج ۱۲ فاز P04):</b> '
    "۱۳ وظیفهٔ WBS-036019..036031 در sim-core — اسکیمای رکورد رویداد با جدول ۱۷ردیفی مشخصات "
    "(۱۸ فیلد فیزیکی) و اعتبارسنج‌های دامنه (۲۰ فیکسچر معتبر، ۴۰ معیوب ۱۰۰٪ ردّ)؛ پیوندهای علّی "
    "با گارد بی‌چرخه همیشه‌فعال روی یک DAG علّی (۲۰/۲۰ فیکسچر چرخه/بی‌چرخه + ویژگی‌محور ۱۰۰۰ حالت)؛ "
    "آرشیو فقط‌الحاقی جهان بدون هیچ عملیات update/delete روی سطح با رونوشت‌های عمیق‌منجمد و "
    "شناسه‌های یکتا و یکنوا (۲۰+۲۰+۲۰ فیکسچر؛ نوشتن ۱۰۰۰ رکوردی با صفر گم‌شدگی)؛ "
    "آزمون ویژگی‌محور فقط‌الحاقی: ۱۰۰۰۰ توالی عملیات تصادفی با مقایسهٔ مدل پس از هر عمل و ۵ جهش "
    "خرابی کاشته‌شده که هرکدام آزمون را FAIL می‌کنند؛ پاکت ۵فیلدی رویداد دامنه‌ها با کاتالوگ بستهٔ "
    "۱۰ فرستندهٔ امضاشده (WAR تا انجماد مشخصاتش بیرون است)؛ سری‌های تاریخی چندوضوحی با زوج افشای "
    "الزامی و قواعد OHLC/بدون‌معامله؛ تخصیص‌دهندهٔ قطعی شناسهٔ رویداد (بذر یکسان ⇒ ۱۰۰۰۰ شناسهٔ "
    "یکسان در ۲۰/۲۰ اجرا؛ تصویر حالتِ اجرای بیگانه ردّ می‌شود)؛ گذرگاه رویداد با مسیریابی رده/دامنه "
    "(۵۰۰ فیکسچر؛ ترتیب تحویل یکسان در ۲۰ اجرا؛ صفر تحویل به دامنهٔ غیرمنطبق)؛ دریافت دامنه‌ای با "
    "دفتر فقط‌الحاقی ردّها و صفر ردِ خاموش (۳۰/۲۰ فیکسچر)؛ فیلتر ناظر-محور خبر/اعلان که فقط از "
    "نماهای دانش KNW می‌خواند (۵۰ رویداد بیرون نما پنهان؛ صفر پنهان‌سازی اشتباه در ۱۰ ناظر؛ "
    "آشکارسازی حداکثر یک‌روزه؛ محتوای blocked هرگز فید نمی‌شود)؛ دو لنگر EVT.SCHEMA (با قرارداد "
    "سریال‌ساز نسخهٔ ۱) و EVT.API (دقیقاً ۳ گروه عمومی) + سند ماژول — ۴۵ آزمون جدید در ۱۱ مجموعه، "
    "verify شش‌مرحله‌ای ×۳ سبز، پوشش ۹۱٫۴/۸۴٫۵، جمع آزمون‌های بستهٔ هسته: ۴۳۵؛ بازبینی "
    "P04-RV-12 دو نقص واقعی کد (کرش bigint در پیام‌های خطای اعتبارسنجی + نشت آرایهٔ زندهٔ داخلی "
    "entries()) و یک نقص دفترکار (ناهم‌راستایی ستونی ردیف‌های CHG-025/026) را بست. با این موج "
    "فاز P04 کامل شد: ۸۳/۸۳.</li>\n    "
)
assert text.count(wave11_item) == 1
text = text.replace(wave11_item, evt_item + wave11_item, 1)

P.write_text(text, encoding="utf-8")
print("dashboard updated: 33.4% (904/2705), P04 complete 83/83, current phase -> P05, EVT milestone added")
