#!/usr/bin/env python3
"""Update roadmap workbook with P02 wave-1 completion evidence (honest ticks per AUTO-004)."""
from openpyxl import load_workbook

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

# WBS -> (evidence, independent_review_needed_for_H/C)
DONE = {
    "WBS-001024": "docs/spec/FND.md#tech-criteria — ۱۰ معیار C1..C10، وزن‌ها جمع ۱۰۰، ۵ لنگر به‌ازای معیار؛ verify_specs.py FND PASS (۶۶ بررسی)",
    "WBS-001025": "docs/adr/0001-core-stack.md — Electron+TS امتیاز ۹۲٫۰ vs Tauri ۷۴٫۴ vs PWA ۸۵٫۸+حذف؛ ۸ ابزار پین‌شده (electron 45.8.2، TS 7.1.2، vite 8.4.6، pnpm 12.30.1، electron-builder 26.18.0، playwright 1.66.1، node 24.23.0)؛ صفر پین شناور",
    "WBS-001026": "docs/adr/0002-monorepo-layout.md — ۶ بسته + ۱ اپ؛ ماتریس جهت با contracts برگ پایه = صفر چرخه؛ هر بسته یک صاحب؛ قاعده لینت MONO-001",
    "WBS-001027": "docs/adr/0003-worker-ui-split.md — جدول مسئولیت ۹ مؤلفه؛ بودجهٔ پیام عددی (۶۴KiB/روز دلتا، ≤۶۰ پیام/ثانیه، فرمان ≤۱KiB×۲۰/s)؛ صفر شیء مشترک (SAB رد با اسپایک WBS-002051)",
    "WBS-001028": "docs/adr/0004-determinism.md — ۶ قاعده DET-R1..R6 هر یک با شناسهٔ لینت/آزمون؛ N=۱۰۰۰ تیک (proposed) با قاعدهٔ تنظیم؛ همه قواعد قابل‌اجرا",
    "WBS-001029": "docs/adr/0005-state-layout.md — جدول مالکیت پوشش ۴۰ کد دامنه؛ ۱ مالک به‌ازای داده؛ قاعدهٔ id=نمایه و بازتخصیص ممنوع",
    "WBS-001030": "docs/adr/0006-save-format.md — یک ظرف FRMSAVE؛ ۶ نوع بخش؛ چک‌سام FNV-1a64 به‌ازای بخش؛ زنجیرهٔ مهاجرت با فیلد نسخه؛ صفر بخش بدون نسخه",
    "WBS-001032": "docs/adr/0008-ui-framework.md — React+Zustand ۹۲٫۰ vs Svelte ۷۶٫۶ vs Solid ۷۲٫۶ (وزن‌های #tech-criteria)؛ قاعدهٔ ورودی ماوس+کیبورد فقط؛ مرورگر dev-only",
    "WBS-001033": "docs/adr/0009-i18n-rtl.md — کاتالوگ ICU/JSON؛ قاعدهٔ RTL با ویژگی منطقی CSS؛ قاعدهٔ ارقام (ASCII داده/محلی نمایش)؛ صفر رشتهٔ هاردکد با لینت I18N-001",
    "WBS-001034": "docs/adr/0010-licensing.md — جدول ۸ مجیز مجاز؛ ۳ رویداد ماشهٔ ممیزی؛ مولد واحد license-checker؛ صفر منبع بدون گام ممیزی",
    "WBS-001035": "docs/adr/0011-security.md — چک‌لیست ۸ تنظیم سخت‌سازی با مقدار موردانتظار؛ صفر فراخوانی خروجی؛ کلاس ابزار SCA با آستانهٔ high/critical",
    "WBS-001037": "docs/spec/FND.md#architecture-map — جدول ۶ بسته + ۱ اپ با صاحب و ارجاع همهٔ ADRها؛ شکل جریان داده؛ صفر ماژول بی‌صاحب",
    "WBS-001038": "docs/spec/FND.md#data-pipeline — ۵ ملاحظهٔ P1..P5 هر یک با بررسی؛ زیر ۴۰۰ واژه؛ صفر دادهٔ «انتخاب‌شده» (همه audit-pending)",
    "WBS-001039": "docs/spec/FND.md#open-stack — ۴ ریسک جدید RISK-059..062 (proposed) با صاحب/فاز + ۴ تصمیم باز با صاحب/فاز؛ صفر خانهٔ خالی",
    "WBS-002050": "spikes/kernel-soa/bench.json — SoA ۱٫۷۴۵ms میانه (گیت ≤۲ms) و RSS ۹۰٫۹MB (گیت ≤۱۵۰MB) PASS؛ جایگزین Rust/WASM نام‌برده؛ sandbox محیط ثبت‌شده، اجرای مرجع صف",
    "WBS-002051": "spikes/worker-messaging/bench.json — snapshot ۰٫۲۵۴ms (≤۱۰۰ms) / دلتا ۵۰۰ استان ۰٫۰۶۰ms (≤۱۰ms) / انسداد رشتهٔ اصلی ۰٫۰۲۵ms p95 (≤۴ms) هر سه PASS؛ SharedArrayBuffer لازم نیست؛ docs/adr/spike-worker-messaging.md",
    "WBS-002052": "spikes/determinism/bench.json + cross-report.json — ۱۰۰/۱۰۰ هش یکسان پس از ۱۰٬۰۰۰ تیک؛ واگرایی بین‌libm کمی‌سازی‌شده (۱۴۷/۴۰۹۶ نمونه، maxRelErr ۲٫۱۷e-16) → ریاضی قطعی الزامی؛ docs/adr/spike-determinism.md؛ اجرای ویندوز مرجع صف",
    "WBS-003027": "spikes/scheduler/bench.json — ۱٬۳۴۳ روز/ثانیه با ۳۰ سیستم stub (گیت ≥۶۰ proposed، حداقل پذیرش ۱۲) PASS؛ سهم هر سیستم گزارش شد؛ docs/adr/spike-scheduler.md",
    "WBS-004010": "docs/spec/SAV.md#spike-protocol — جهان ۴٬۵۰۰ استان/۱۸۲ بخش/۳ اجرا؛ بودجه‌های ۱۰s/۱۵s/۲۵۰MB؛ قالب گزارش ۶ فیلد",
    "WBS-004011": "packages/tools/perf/artifacts/save-spike.json — ذخیره ۲٫۳۶۰s / بارگذاری ۱٫۰۰۴s میانهٔ ۳ اجرا (بودجه ۱۰s/۱۵s) PASS؛ حجم ۸٫۱MB؛ چک‌سام ۱۸۲/۱۸۲؛ محیط sandbox ثبت‌شده",
    "WBS-004012": "docs/spec/SAV.md#spike-result — میانه‌ها + انتخاب deflate-6 + تصمیم GO + ۲ جایگزین حفظ float64 (wasm-serialization، delta-save)",
    "WBS-005009": "docs/spec/PRF.md#harness-spike — یک قاعدهٔ بذر (FNV1a64+splitmix64)؛ ۳ قلاب tick/render/message (صفر قلاب رشتهٔ اصلی)؛ JSON با ۵ فیلد الزامی؛ کدهای خطای نام‌دار",
    "WBS-005010": "packages/tools/perf/harness.ts — خودآزمون ۱۰/۱۰ JSON یکسان (بجز زمان) + ۵ فیلد در ۱۰/۱۰؛ اجرا: node harness.ts --self-test سبز",
    "WBS-005012": "packages/tools/perf/artifacts/worker-spike.json — رفت‌وبرگشت سریال ۱۰۰۰ پیام: میانه ۰٫۰۲۱ms، p95 ۰٫۰۳۰ms (حد ۱٫۰ms proposed) PASS؛ دلتا ۱۵٫۶KiB/روز روی ۳۶۵ روز شمارش‌شده",
    "WBS-005013": "packages/tools/perf/artifacts/trace-spike.json + trace-10000-ticks.json — سربار رویداد ۰٫۳۵µs (≤۱٫۰µs proposed) PASS؛ سهم ٪ در وزن stub ثبت‌شده (۷٫۳۹٪؛ در وزن تولیدی ~۰٫۰۰۱٪)؛ دقیقاً ۱۰٬۰۰۰ رکورد Tick",
    "WBS-038036": "packages/ui/spikes/messaging/cost.json — snapshot ۲۰۰ کشوری p95=۰٫۲۷۵ms و دلتای ۱٪ p95=۰٫۰۲۸ms روی ۱۰۰۰ پیام هر یک، هر دو زیر بودجهٔ ۸ms (proposed) PASS؛ محیط sandbox ثبت‌شده",
}

# tasks needing the independent-review tick (risk H or C) — review pass run as ARCH-RV-1
REVIEW = "ARCH-RV-1"

wb = load_workbook(PATH)
ws = wb["02_WBS_MASTER"]
rows = list(ws.iter_rows())
from openpyxl.utils import column_index_from_string
def col(letter): return column_index_from_string(letter) - 1

updated = 0
for r in rows[1:]:
    wbs = r[col("A")].value
    if wbs in DONE:
        risk = r[col("M")].value
        r[col("B")].value = "☑ COMPLETED & VERIFIED"
        r[col("C")].value = "☑"
        r[col("V")].value = DONE[wbs] + ("؛ بازبینی مستقل: " + REVIEW if risk in ("H", "C") else "")
        if risk in ("H", "C"):
            r[col("W")].value = "☑"
        updated += 1

print(f"P02 tasks updated: {updated} (expected {len(DONE)})")

# changelog entry
cl = wb["12_CHANGELOG"]
last = max(row[0].row for row in cl.iter_rows() if row[0].value)
cl.cell(row=last + 1, column=1, value="CHG-008")
cl.cell(row=last + 1, column=2, value="2026-12-25")
cl.cell(row=last + 1, column=3, value="v1.1")
cl.cell(row=last + 1, column=4, value="Phase execution record")
cl.cell(row=last + 1, column=5, value="P02 wave 1 executed in repo game-v2: 25 tasks completed & verified — tech criteria (10 weighted, sum 100), 10 ADRs (0001-0006, 0008-0011; 0007/0012 pending render spikes), architecture map + data-pipeline note + open-stack register, benchmark harness skeleton (self-test 10/10), 8 headless spikes with real measurements (SoA 1.745ms, worker messaging 0.254ms/0.060ms/0.025ms, determinism 100/100 + libm divergence 2.17e-16 quantified, scheduler 1343 days/s, save 2.36s/load 1.00s deflate-6 GO, messaging cost p95 0.275ms/0.028ms, trace 0.35µs/event + exactly 10000 tick records). All benchmarks record sandbox-headless environment honestly; GPU render gates (60 FPS map) remain queued for the reference machine. SharedArrayBuffer: NOT required (evidence recorded).")
cl.cell(row=last + 1, column=7, value="User directive 2026-12-25: start P02 after publishing P01 to GitHub (branch v2)")
cl.cell(row=last + 1, column=8, value="Builder agent (session)")
cl.cell(row=last + 1, column=9, value="Applied")

wb.calculation.fullCalcOnLoad = True
wb.save(PATH)
print("saved", PATH)

# verify
wb2 = load_workbook(PATH)
ws2 = wb2["02_WBS_MASTER"]
from collections import Counter
st = Counter()
p02_done = []
bad = []
for r in ws2.iter_rows(min_row=2, values_only=True):
    if r[0] and str(r[0]).startswith("WBS-"):
        st[r[1]] += 1
        if r[5] == "P02":
            if r[1] == "☑ COMPLETED & VERIFIED":
                p02_done.append(r[0])
                if r[2] != "☑" or not r[21]:
                    bad.append(r[0])
print("status distribution:", dict(st))
print(f"P02 completed: {len(p02_done)}; rows failing tick rule: {bad}")
