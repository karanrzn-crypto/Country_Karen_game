#!/usr/bin/env python3
"""Update roadmap workbook with P02 wave-2 completion evidence (honest ticks per AUTO-004).

Wave 2 (2026-12-25, session after the publishing/rebase fix):
  - ADR-0007 map engine (WBS-001031) — 5 numeric gates (proposed) + PixiJS fallback
  - ADR-0012 performance strategy (WBS-001036) — 9 budgets tied to benchmark ids
  - Harness public API (WBS-005015) — 3 entry points, 2 spikes, ci-run GREEN
  - GEO RenderMap interface (WBS-008010) — 6 typed methods + 5 events
  - GEO CRS decision (WBS-008012) — numbers reproduced in-repo (spikes/crs/)
  - GEO picking rules (WBS-008013) — 3 tolerances + 8 overlap cases
"""
from openpyxl import load_workbook

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

DONE = {
    "WBS-001031": "docs/adr/0007-map-engine.md — ۵ دروازهٔ عددی همه (proposed): زوم جهان ≥۶۰FPS با ≥۴۰۰۰ چندضلعی+۲۰۰۰ نماد؛ ≤۲۴ لایه با افت ≤۵٪؛ رنگ‌آمیزی ۴۵۰۰ استان ≤۱۶ms؛ حافظهٔ پشتهٔ نقشه ≤۵۱۲MB؛ زوم شهر ≥۳۰FPS؛ هر دروازه معیار PASS/FAIL صریح دارد (صفر دروازه بدون مقدار گذر/شکست)؛ fallback نام‌برده: PixiJS پشت RenderMap با ۳ معیار تعویض عددی؛ رأی نهایی در صف ماشین مرجع طبق قاعدهٔ خط پایهٔ PRF#gates",
    "WBS-001036": "docs/adr/0012-performance.md — ۹ بودجهٔ عددی همه (proposed) هر یک متصل به دقیقاً ۱ شناسهٔ بنچمارک (MAP-W، MAP-C، SIM-10Y، AI-PLAN، MKT-CLR، HIST-100Y، SAVE-100Y/LOAD-100Y، W-MSG)؛ ستون کلاس سخت‌افزار هدف (Iris Xe/6c/16GB) در همهٔ ۹ ردیف (صفر بودجهٔ یتیم)؛ +۲ سقف سراسری (≤۴GB، ≤۱۰s سردراه‌اندازی)؛ قاعدهٔ بنچمارک و قاعدهٔ بهینه‌سازی فقط‌نقطهٔ‌داغ (≥۵٪ بودجه در پروفایل ثبت‌شده، صفر بهینه‌سازی پیش‌بینانه)؛ ۴ سنجهٔ sandbox واقعی از موج ۱ ارجاع شده",
    "WBS-005015": "packages/tools/perf/index.ts — ۳ نقطهٔ ورود مستند عمومی: spikeCatalog / harnessSelfTest / runSpike (کدهای خطای نام‌دار UNKNOWN_SPIKE/SPIKE_CRASHED/ARTIFACT_MISSING/VERDICT_FAIL)؛ ۲ اسپایک ثبت‌شده از طریق API اجرا می‌شوند: PRF-TRACE-SPIKE و PRF-SAVE-SPIKE؛ ci-run.ts سبز: «CI-RUN GREEN: 2 spikes + self-test — 0 failures» (اجرای ۲۰۲۶-۱۲-۲۵؛ self-test 10/10، save median 1.021s)؛ اتصال Vitest/CI واقعی در P03 (WBS-003005) — این اجرا قرارداد هم‌ارز CI است",
    "WBS-008010": "docs/spec/GEO.md#rendermap-interface — ۶ متد الزامی با ورودی/خروجی تایپ‌شده (addLayer، setLayerColors، setSymbols، pick، setCamera، on) + ۵ رویداد تایپ‌شده؛ صفر متد بدون تایپ (قاعدهٔ ۱ جدول)؛ ۶ قاعدهٔ رابط بدون استثنا؛ جدول سازگاری پیاده‌سازی‌ها به WBS-008009/008045/008011 متصل",
    "WBS-008012": "docs/spec/GEO.md#coordinate-systems — ۳ موردکاربرد × دقیقاً ۱ CRS × ۱ روش (نمایش EPSG:3857 / اندازه‌گیری WGS84+ژئودزیک وینسنی+مساحت اتزالیک / ذخیره WGS84)؛ ۳ جفت‌شهر آزمایشی: اختلاف +۴۵٫۹۳٪ و +۲۳٫۶۵٪ و +۲۷٫۰۷٪ ≫ آستانهٔ ۰٫۵٪ → استفادهٔ صفحه‌ای رد؛ مساحت +۴۹٫۴٪ → رد؛ اعداد با spikes/crs/crs_calc.py در مخزن بازتولید شدند (خروجی: spikes/crs/output.txt)؛ صفر موردکاربرد بدون CRS",
    "WBS-008013": "docs/spec/GEO.md#picking — جدول اولویت ۳ ردیف (نماد پویا/شهر/استان) با تلورانس عددی px همه (proposed): ۱۲/۸/۰؛ شکست‌گوشته با id پایدار کوچک‌تر قطعی و مستقل از ترتیب رندر؛ جدول ۸ حالت هم‌پوشانی = ۱۰۰٪ پوشش، صفر حالت تعریف‌نشده؛ بودجهٔ پاسخ ≤۵ms به‌ازای حرکت ماوس (proposed)",
}

# tasks needing the independent-review tick (risk H or C) — review pass run as ARCH-RV-2
REVIEW = "ARCH-RV-2"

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

print(f"P02 wave-2 tasks updated: {updated} (expected {len(DONE)})")

# changelog entry
cl = wb["12_CHANGELOG"]
last = max(row[0].row for row in cl.iter_rows() if row[0].value)
cl.cell(row=last + 1, column=1, value="CHG-009")
cl.cell(row=last + 1, column=2, value="2026-12-25")
cl.cell(row=last + 1, column=3, value="v1.2")
cl.cell(row=last + 1, column=4, value="Phase execution record")
cl.cell(row=last + 1, column=5, value="P02 wave 2 executed in repo game-v2: 6 tasks completed & verified — ADR-0007 map engine (5 numeric gates all (proposed) + PixiJS fallback with 3 numeric switch criteria), ADR-0012 performance strategy (9 budgets, each tied to exactly 1 benchmark id, all with target hardware class), harness public API index.ts (3 documented entry points: spikeCatalog/harnessSelfTest/runSpike; ci-run GREEN: 2 spikes + self-test, 0 failures; save median 1.021s re-measured), GEO RenderMap interface (6 typed methods, 0 untyped, 5 events, 6 rules), GEO CRS decision verified with in-repo reproduction (spikes/crs/crs_calc.py — Tehran-Moscow +45.93%, Cairo-Istanbul +23.65%, NY-LA +27.07%, area +49.4%; planar rejected), GEO picking rules (3 numeric tolerances 12/8/0px, stable-ID tie-break, 8 overlap cases = 100% coverage). GPU render gates (WBS-005011/008009/008045/008046, UIX spikes 038030-038035) remain queued for the reference machine per PRF#gates baseline rule. verify_specs.py: 1009 checks, 0 failures.")
cl.cell(row=last + 1, column=7, value="User directive 2026-12-25: continue after fixing the git push problem and re-publishing (main rebased & pushed, gh-pages redeployed)")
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
