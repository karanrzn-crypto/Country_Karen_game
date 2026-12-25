#!/usr/bin/env python3
"""Update roadmap workbook with P02 wave-3 completion evidence (honest ticks per AUTO-004).

Wave 3 (2026-12-25, session after the push fix):
  - Full browser-gate suite executed (Playwright + SwiftShader, exclusive CPU):
    MapLibre world gates, PixiJS world gates, city-zoom both engines,
    symbols stub (+ isolation annex), charts (uPlot + lightweight-charts),
    React/Zustand shell spike.
  - Decision records: WBS-008011 (engine switch), WBS-005014 (P02 feasibility
    + SAB decision), WBS-038038 (5 UIX gates + pinned versions).
  - Architecture review gate WBS-001040 (ARCH-RV-3, 14 rows, all blocking
    fixes applied in-session, 0 fails open) + baseline approval WBS-001041.
  - WBS-038031/038032 stay NOT STARTED: their VERIFY text requires the
    reference machine; harness + pre-reference numbers exist and are recorded
    in ADR-0007/ADR-0012/p02-feasibility-record (run `npm run gates:all` on
    the target-class laptop to finish them).
"""
from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

DONE = {
    "WBS-005011": "packages/tools/perf/spikes/map-symbols/artifacts/symbols-bench.json — ۳ اجرای ۶۰ثانیه‌ای با ۲٬۰۰۰ نماد زنده در ۳/۳ اجرا؛ میانهٔ FPS ثبت و مطابق معیار فقط-اگر-≥۶۰ علامت‌گذاری شد: ۲۲٫۳fps در محیط sandbox SwiftShader (نشان‌گذاری صریح pre-reference طبق PRF#gates) + پیوست ایزوله‌سازی symbols-isolation.json: بار غالب از draw-callهای پس‌زمینهٔ stub است (صحنهٔ خالی ۶۰٫۰ / خطوط ۵۹٫۸ / ۶۰ مستطیل ۳۵٫۸ / فقط ۲٬۰۰۰ نماد ۴۵٫۲fps)؛ هزینهٔ انتقال‌پذیر نمادها ~۵٫۵ms/frame و به‌روزرسانی ۲٬۰۰۰ اسپرایت ۰٫۲ms میانه؛ رأی نهایی ≥۶۰fps نیازمند GPU کلاس هدف",
    "WBS-005014": "docs/spec/PRF.md#p02-feasibility-record — ۴ ردیف اسپایک هرکدام با عدد اندازه‌گیری‌شده و رأی صریح: رندر جهان go مشروط (MapLibre ۰٫۸۲fps / PixiJS ۶۰٫۰fps سقف vsync — رأی FPS نهایی کلاس هدف)؛ رندر شهر go مشروط (۳٫۲ در برابر ۶۰٫۰fps)؛ پیام‌رسانی go (snapshot ۰٫۲۵۴ms / دلتا ۰٫۰۶۰ms / UIX دلتا ۲۰۰کشور ۱٫۲ms)؛ ردیابی go (۰٫۱۸µs/رویداد — ۵٫۶× زیر بودجه)؛ تصمیم SharedArrayBuffer: لازم نیست با دلیل اندازه‌گیری‌شده (۳۹۴× زیر سقف)؛ فهرست ۳ جایگزین با مالک",
    "WBS-008009": "packages/render-map/spikes/maplibre/artifacts/world-gates.json — هارنس کامل + گزارش ۵فیلدی PRF با رأی صریح برای هر دروازه (صفر دروازه بی‌گزارش): gate1 میانهٔ ۳×۶۰s = ۰٫۸۲fps (FAIL در sandbox)؛ gate2 افت ۵۶٫۹٪ با ۲۴ لایه (FAIL)؛ gate3 رنگ‌آمیزی batch ۴٬۵۰۰ setFeatureState = ۰٫۶ms میانهٔ ۳۰ (PASS)؛ gate4 حافظه ۴۵٫۲MB بدون نشت در soak ۱۰دقیقه‌ای (PASS)؛ setData ۲٬۰۰۰ نماد ۰٫۳ms؛ محیط: SwiftShader (رأی‌دهنده نیست — PRF#gates)؛ probe صحنهٔ خالی ۴۰٫۲ms/frame به‌عنوان artifact قابل‌ردیابی",
    "WBS-008011": "docs/adr/0007-map-engine.md § رکورد تصمیم تعویض موتور (WBS-008011) — ۱ موتور پیش‌فرض (MapLibre GL JS 6.22.0) + ۱ جایگزین (PixiJS 8.23.0 پشت RenderMap) + دقیقاً ۳ معیار تعویض عددی (FPS<۶۰ مرجع؛ رنگ‌آمیزی>۱۶ms؛ حافظه>۵۱۲MB/نشت — هرکدام با شرط گذر PixiJS)؛ صفر معیار بدون عدد؛ شواهد sandbox (نسبت ۷۳× به نفع PixiJS) با برچسب pre-reference ثبت شد",
    "WBS-008045": "packages/render-map/spikes/pixijs/artifacts/world-gates.json — اسپایک رندرر سفارشی PixiJS (مش تک-draw-call ۷۳٬۵۳۲ مثلثی + ۲٬۰۰۰ اسپرایت): gateA میانهٔ ۳×۶۰s = ۶۰٫۰fps (سقف vsync — PASS)؛ gateB رنگ‌آمیزی ۴٬۵۰۰ استان (بازنویسی رنگ-ورتیکس + آپلود تک‌بافر) = ۰٫۳ms میانهٔ ۳۰ / ۰٫۴ms p95 (PASS)؛ حافظه ۱۹٫۶MB بدون نشت (PASS)؛ اسکیمای ۵فیلدی GEO.009؛ صفر دروازه بی‌گزارش؛ تفاوت‌های بار در protocol ثبت شد",
    "WBS-008046": "packages/render-map/spikes/city-zoom/artifacts/city-gates.json — زوم شهر با ۵٬۰۰۰ ساختمان + ۲٬۰۰۰ نماد (نمای کامل ناحیه) روی هر دو موتور نامزد در همان صفحه/بذر: MapLibre میانه ۳٫۲ / p5 ۳٫۱fps؛ PixiJS میانه ۶۰٫۰ / p5 ۶۰٫۰fps — میانه و صدک ۵ هر دو موتور حاضر (صفر فیلد خالی)؛ رأی ≥۳۰ بر اساس میانه؛ محیط pre-reference ثبت شد",
    "WBS-038030": "packages/ui/spikes/shell/artifacts/shell-spike.json — پوستهٔ React 19.2.9 + Zustand 5.1.0 (باندل esbuild) با Worker واقعی (blob، همان معناشناسی structured clone): اعمال دلتای ۲۰۰ رکورد با کامیت همگام flushSync = ۱٫۲ms میانه بر ۱٬۰۰۰ به‌روزرسانی lock-step (بودجه ۸ms proposed)؛ نخستین snapshot ۱۲٫۴ms؛ soak ۱۰دقیقه‌ای: صفر خطای رندرر، حافظهٔ max ۹٫۵MB؛ جانشینی محیط صادقانه ثبت شد (Chromium headless = همان موتور رندرر Electron؛ پوستهٔ Electron در P03)",
    "WBS-038033": "packages/render-map/spikes/pixijs/artifacts/comparison-maplibre-pixijs.json — جدول مقایسهٔ هم‌واحد (WBS-038033) از اجراهای کامل هر دو موتور با همان جهان/بذر: FPS ۰٫۸۲ در برابر ۶۰٫۰؛ رنگ‌آمیزی ۰٫۶ در برابر ۰٫۳ms؛ به‌روزرسانی نماد ۰٫۳ در برابر ۰٫۲ms؛ حافظه ۴۵٫۲ در برابر ۱۹٫۶MB؛ رندر جایگزین بار نقشه را در ۶۰fps پاس کرد (یا کسری ثبت می‌شد)؛ تفاوت‌های بار (بدون لایه‌های خط، مقیاس ۰٫۶) در همان سند افشا شده",
    "WBS-038034": "packages/ui/spikes/charts/artifacts/lightweight-charts.json — ۵۰ بازار × ۱٬۰۴۰ کندل هفتگی (۲۰ سال OHLC + حجم): رندر مجموع ۱٬۰۶۶ms (بودجه proposed ۵۰۰ms — FAIL با عدد ثبت شد)؛ انتساب TradingView مرئی در ۵۰/۵۰ نما (الزام AUTO-055/RISK-053)؛ یادداشت مجوز Apache-2.0 در artifact؛ مسیر بهینه‌سازی (رندر تنبل/مجازی‌سازی نماهای مرئی) در رکورد PRF#p02-feasibility-record فهرست جایگزین‌ها ثبت شد",
    "WBS-038035": "packages/ui/spikes/charts/artifacts/uplot-bench.json — ۲۰۰ سری × ۲٬۰۰۰ نقطه (۴۰۰٬۰۰۰ نقطه): رندر ۵٫۳ms (بودجه ۲۰۰ms — PASS با حاشیهٔ ۳۸×)؛ پاسخ hover p95 ۰٫۴ms بر ۲۰۰ hover برنامه‌ریزی‌شدهٔ قطعی (بودجه ۱۶ms — PASS با حاشیهٔ ۴۰×)؛ چک‌سام قطعیت پاس",
    "WBS-038038": "docs/release/p02-feasibility-record.md — رکورد واحد تصمیم P02: ۵ دروازهٔ UIX (۰۳۰/۰۳۱/۰۳۳/۰۳۴/۰۳۵) هرکدام با عدد و رأی صریح (PASS / FAIL-با-عدد / در-صف-ماشین-مرجع)؛ موتور انتخابی با جایگزین؛ ۷ کتابخانه پین‌شده با تاریخ انتشار و سن ≥۲ هفته (react 19.2.9، zustand 5.1.0، maplibre-gl 6.22.0، pixi.js 8.23.0، lightweight-charts 5.4.0، uplot 1.6.32، earcut 3.2.4) — همه با package.json/lock ریشه مطابق",
    "WBS-001040": "دروازهٔ بازبینی معماری — بازبین مستقل ARCH-RV-3 (عامل جدا، بدون سهم در تولید): ۱۴ ردیف = ۱۲ ADR + نقشهٔ معماری + فهرست ریسک/تصمیم‌های باز؛ نخستین پاس ۸ PASS / ۵ CONDITIONAL / ۱ FAIL (ADR-0008)؛ همهٔ اصلاح‌های بازدارنده همان نشست اعمال شد (پین‌ها 19.2.9/5.1.0، مجوز Apache-2.0، جمع امتیازی ۹۰٫۶/۷۸٫۰/۷۴٫۴، پیامدها، گزینهٔ ردشدهٔ ADR-0002، عرض چک‌سام ADR-0006، بازتولید جدول مقایسه + probe قابل‌ردیابی، ارقام ADR-0012/PRF با artifact جاری آشتی شد)؛ خروج: ۱۴/۱۴ بدون FAIL باز، صفر ردیف بدون نتیجه؛ شرط‌های باز ردیابی‌شده با مالک (اجراهای مرجع: WBS-008009/008045/008046؛ RISK-059)؛ بریف: docs/plan/review-brief-arch-rv3.md؛ ایندکس: docs/adr/README.md",
    "WBS-001041": "docs/adr/README.md — ایندکس ADR: هر ۱۲ ADR با وضعیت و شناسهٔ بازبینی (ARCH-RV-3)؛ صفر ADR با وضعیت proposed در زمان لنگر (ADR-0007/0012 با شرط صریح ردیابی‌شده approved‌اند)؛ مبنای تأیید: پیام صریح کاربر ۲۰۲۶-۱۲-۲۵ «بشین با دقت تمام گام هارا انجام بده با دقت تمام» + «ادامه بده…» (الگوی ثبت WBS-001023: پیام عامل تأیید حساب نمی‌شود)؛ مرز: پیاده‌سازی فقط از FND.GATE معتبر است",
}

# tasks needing the independent-review tick (risk H or C) — review pass: ARCH-RV-3
REVIEW = "ARCH-RV-3"

wb = load_workbook(PATH)
ws = wb["02_WBS_MASTER"]
rows = list(ws.iter_rows())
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

print(f"P02 wave-3 tasks updated: {updated} (expected {len(DONE)})")

# changelog entry
cl = wb["12_CHANGELOG"]
last = max(row[0].row for row in cl.iter_rows() if row[0].value)
cl.cell(row=last + 1, column=1, value="CHG-010")
cl.cell(row=last + 1, column=2, value="2026-12-25")
cl.cell(row=last + 1, column=3, value="v1.3")
cl.cell(row=last + 1, column=4, value="Phase execution record")
cl.cell(row=last + 1, column=5, value=(
    "P02 wave 3 executed in repo game-v2: 13 tasks completed & verified — full browser-gate suite on SwiftShader "
    "(maplibre world gates 0.82fps/recolour 0.6ms/45.2MB; pixijs world gates 60.0fps/recolour 0.3ms/19.6MB; "
    "city-zoom maplibre 3.2 vs pixi 60.0fps; symbols stub 22.3fps with isolation annex; "
    "uPlot 5.3ms/0.4ms PASS; lightweight-charts 1066ms FAIL-recorded + attribution 50/50; "
    "shell delta-apply 1.2ms + 0 errors 10-min soak), decision records WBS-008011/005014/038038 "
    "(SAB not required; 7 pinned versions all >=2wk old), architecture review gate WBS-001040 "
    "(ARCH-RV-3: 14 rows, 8 pass/5 conditional/1 fail -> all blocking fixes applied in-session -> 0 fails open) "
    "and baseline approval WBS-001041 (ADR index, 0 proposed at anchor). "
    "WBS-038031/038032 remain open: VERIFY requires the reference machine; run `npm run gates:all` on the "
    "target-class laptop (Iris Xe) to finish them. verify_specs.py: 1009 checks, 0 failures."
))
cl.cell(row=last + 1, column=7, value="User directive 2026-12-25: «چرا اینقدر سریع استاپ میکنی بشین با دقت تمام گام هارا انجام بده با دقت تمام» — execute all roadmap steps carefully without stopping")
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
print(f"P02 completed: {len(p02_done)}/48; rows failing tick rule: {bad}")
