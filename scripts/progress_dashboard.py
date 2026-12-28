#!/usr/bin/env python3
# progress_dashboard.py — Persian RTL progress dashboard for the Farmandeh v2 rebuild.
# Data source: game-v2/docs/plan/wbs_all.json (the workbook digest), phase + system counts.
# Persian text is shaped with arabic_reshaper + python-bidi and rendered with FreeSerif.
import json
from collections import defaultdict

import arabic_reshaper
import matplotlib
matplotlib.use("Agg")
import matplotlib.font_manager as fm
import matplotlib.pyplot as plt
from bidi.algorithm import get_display
from matplotlib.patches import FancyBboxPatch

fm.fontManager.addfont("/usr/share/fonts/truetype/freefont/FreeSerif.ttf")
fm.fontManager.addfont("/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf")
plt.rcParams["font.family"] = ["FreeSerif", "DejaVu Sans"]
plt.rcParams["axes.unicode_minus"] = False

FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")

def fa(text: str) -> str:
    """Shape + bidi-reorder Persian text for matplotlib."""
    return get_display(arabic_reshaper.reshape(text))

def n(num, sep=True):
    """Format a number with Persian digits (and Persian thousands separator)."""
    s = f"{num:,}" if sep else str(num)
    return s.translate(FA_DIGITS).replace(",", "٬")

def pct(a, b):
    return n(round(100 * a / b, 1), sep=False).replace(".", "٫")

# ---------------------------------------------------------------- data ----
WBS = "/home/z/my-project/game-v2/docs/plan/wbs_all.json"
tasks = json.load(open(WBS, encoding="utf-8"))

phases = defaultdict(lambda: [0, 0])
for t in tasks:
    p = t.get("Phase", "?")
    counted = t.get("Counted", True) is not False
    if not counted:
        continue
    phases[p][1] += 1
    if str(t.get("Status", "")).startswith("\u2611"):
        phases[p][0] += 1

total_done = sum(v[0] for v in phases.values())
total_all = sum(v[1] for v in phases.values())
# wave-4 close facts (workbook ledger, 2026-12-29): 920/2705 = 34.0%
assert total_done == 920 and total_all == 2705, (total_done, total_all)

geo_done, geo_all = phases["P05"]
later = [p for p in phases if p > "P05"]
later_done = sum(phases[p][0] for p in later)
later_all = sum(phases[p][1] for p in later)

# ---------------------------------------------------------------- style ---
BG = "#0a1120"; CARD = "#111a2e"; CARD2 = "#0d1526"
INK = "#e8edf7"; MUTED = "#8fa1bd"; LINE = "#22304d"
ACC = "#4da3ff"; GOOD = "#2fbf71"; WARN = "#f5a623"; DIM = "#2c3a57"

fig = plt.figure(figsize=(13.6, 8.4), dpi=150, facecolor=BG)

def card(x, y, w, h, fc=CARD):
    fig.patches.append(FancyBboxPatch(
        (x, y), w, h, boxstyle="round,pad=0.012,rounding_size=0.018",
        transform=fig.transFigure, facecolor=fc, edgecolor=LINE, linewidth=1.2,
        mutation_aspect=1.6))

def txt(x, y, s, size=11, color=INK, weight="normal", ha="right", va="center"):
    fig.text(x, y, s, fontsize=size, color=color, fontweight=weight, ha=ha, va=va)

# ---------------------------------------------------------------- header --
card(0.025, 0.855, 0.95, 0.115)
txt(0.955, 0.935, fa("«فرمانده» — بازی استراتژی کلان دوبعدی روی نقشهٔ واقعی زمین"),
    size=17.5, weight="bold")
txt(0.955, 0.882,
    fa("وضعیت بازسازی نسخهٔ ۲ — دفترکار راه نقشه: ") + n(total_all)
    + fa(" وظیفه، ") + n(33) + fa(" فاز، ") + n(40) + fa(" سیستم — تاریخ: ۱۴۰۵/۱۰/۰۸"),
    size=10.5, color=MUTED)
# overall donut on the LEFT end of the header
axd = fig.add_axes([0.045, 0.845, 0.24, 0.135]); axd.set_facecolor("none")
share = total_done / total_all
axd.pie([share, 1 - share], startangle=90, counterclock=False,
        colors=[ACC, DIM], wedgeprops=dict(width=0.34, edgecolor=BG))
axd.text(0, 0.08, pct(total_done, total_all) + fa("٪"), ha="center", va="center",
         fontsize=15, color=ACC, fontweight="bold")
axd.text(0, -0.42, fa("پیشرفت کل (۹۲۰ وظیفه)"), ha="center", va="center", fontsize=8.5, color=MUTED)

# ------------------------------------------------- phase bars (right col) --
card(0.36, 0.315, 0.615, 0.505)
txt(0.955, 0.775, fa("پیشرفت فازها (مسیر راه ۳۳‌فازی)"), size=13, weight="bold")

rows = [
    ("P01", "تکمیل طراحی و انجماد مشخصات", *phases["P01"], GOOD),
    ("P02", "معماری فنی و اسپایک‌های امکان‌سنجی", *phases["P02"], WARN),
    ("P03", "زیرساخت توسعه و ابزار مهندسی", *phases["P03"], WARN),
    ("P04", "هستهٔ شبیه‌سازی و جریان بازی", *phases["P04"], GOOD),
    ("P05", "جغرافیا، مرزها و دادهٔ نقشه (در جریان)", *phases["P05"], ACC),
    ("P06+", f"۲۸ فاز بعدی (شبیه‌ساز، اقتصاد، دیپلماسی، جنگ، رابط…)", later_done, later_all, DIM),
]
BAR_X0, BAR_W = 0.40, 0.36          # bar geometry (in figure coords)
y = 0.715
for code, label, done, all_, col in rows:
    txt(0.955, y + 0.014, fa(f"{code} — {label}"), size=10.3)
    frac = done / all_
    # track
    fig.patches.append(FancyBboxPatch((BAR_X0, y - 0.006), BAR_W, 0.026,
        boxstyle="round,pad=0.002,rounding_size=0.012", transform=fig.transFigure,
        facecolor=CARD2, edgecolor=LINE, linewidth=0.8, mutation_aspect=1.6))
    if frac > 0:
        fig.patches.append(FancyBboxPatch((BAR_X0, y - 0.006), max(BAR_W * frac, 0.012), 0.026,
            boxstyle="round,pad=0.002,rounding_size=0.012", transform=fig.transFigure,
            facecolor=col, edgecolor="none", mutation_aspect=1.6))
    # value chip on the left of the bar
    txt(BAR_X0 - 0.015, y + 0.007,
        n(done) + fa(" از ") + n(all_) + fa("  (") + pct(done, all_) + fa("٪)"),
        size=9.3, color=MUTED, ha="left")
    y -= 0.072

# --------------------------------------------------- current wave (left) ---
card(0.025, 0.315, 0.315, 0.505)
txt(0.315, 0.775, fa("موج ۴ فاز P05 — کامل شد"), size=12.5, weight="bold")
txt(0.315, 0.741, fa("سامانهٔ GEO — دادهٔ سکونتگاه‌ها"), size=9.5, color=MUTED)

wave = [
    ("done", "WBS-008047", "منبع دادهٔ نقاط سکونتگاه + ممیزی مجوز"),
    ("done", "WBS-008050", "اندیس فضایی: نقطه-در-استان و جعبه"),
    ("done", "WBS-008049", "مدل رکورد سکونتگاه + اعتبارسنج والد"),
    ("done", "WBS-008048", "مجموعه‌دادهٔ سکونتگاه‌ها با استانِ والد"),
]
chip_col = {"done": GOOD, "active": WARN, "todo": DIM}
y = 0.695
for status, code, label in wave:
    # status dot
    fig.patches.append(plt.Circle((0.292, y), 0.011, transform=fig.transFigure,
                                  facecolor=chip_col[status], edgecolor="none"))
    txt(0.278, y, code, size=9.2, color=ACC,
        weight="bold", ha="left")
    # two-line label for the Persian description
    words = fa(label)
    txt(0.278, y - 0.036, words, size=8.8, color=INK, ha="left")
    y -= 0.092

txt(0.315, 0.352, fa("۴ از ۴ وظیفهٔ موج انجام و کامیت شد (CHG-031)"), size=8.8, color=MUTED)
txt(0.315, 0.330, fa("گام بعدی: موج ۵ — مرزها و ادعاها (WBS-008027)"), size=8.8, color=MUTED)

# -------------------------------------------------------- systems strip ----
card(0.025, 0.185, 0.95, 0.105)
txt(0.955, 0.262, fa("سامانه‌های پیشرو از ") + n(40) + fa(" سامانهٔ بازی"), size=11.5, weight="bold")
sys_row = [("FND", 56, 59), ("KRN", 48, 56), ("TST", 39, 62), ("AIC", 42, 79),
           ("EVT", 31, 71), ("UIX", 36, 126), ("GEO", 35, 77), ("SAV", 25, 56)]
x = 0.945
for code, d_, a_ in sys_row:
    frac = d_ / a_
    txt(x, 0.239, code, size=9.5, color=ACC, weight="bold", ha="left")
    fig.patches.append(FancyBboxPatch((x - 0.004, 0.206), 0.098, 0.020,
        boxstyle="round,pad=0.002,rounding_size=0.010", transform=fig.transFigure,
        facecolor=CARD2, edgecolor=LINE, linewidth=0.7, mutation_aspect=1.6))
    fig.patches.append(FancyBboxPatch((x - 0.004, 0.206), max(0.098 * frac, 0.008), 0.020,
        boxstyle="round,pad=0.002,rounding_size=0.010", transform=fig.transFigure,
        facecolor=ACC if code != "GEO" else WARN, edgecolor="none", mutation_aspect=1.6))
    txt(x + 0.094, 0.216, n(d_) + "/" + n(a_), size=8, color=MUTED, ha="left")
    x -= 0.118

# ---------------------------------------------------------- quality row ----
card(0.025, 0.045, 0.95, 0.115)
txt(0.955, 0.135, fa("دروازه‌های کیفیت (همه سبز)"), size=11.5, weight="bold")
quals = [
    ("CI زنده و سبز", "سه جریان: ci / perf-smoke / security روی GitHub Actions"),
    ("راستی‌آزمایی شش‌مرحله‌ای", "type-check، lint، مرزها، unit، fast-test، coverage"),
    ("پوشش آزمون بستهٔ GEO", "خطوط ۹۶٫۱٪ / شاخه‌ها ۸۸٫۱٪ (حد لازم: ۸۰/۷۰)"),
    ("کاتالوگ آزمون‌ها", "بیش از ۴۲۳ آزمون ثبت‌شده با شواهد قابل اجرا"),
]
x = 0.955
for title, sub in quals:
    fig.patches.append(plt.Circle((x - 0.008, 0.104), 0.008, transform=fig.transFigure,
                                  facecolor=GOOD, edgecolor="none"))
    txt(x - 0.024, 0.104, fa(title), size=9.6, weight="bold", ha="right")
    txt(x, 0.073, fa(sub), size=8.2, color=MUTED, ha="right")
    x -= 0.232

fig.savefig("/home/z/my-project/download/progress-dashboard-fa.png",
            facecolor=BG, bbox_inches="tight", pad_inches=0.25)
print("saved /home/z/my-project/download/progress-dashboard-fa.png")
