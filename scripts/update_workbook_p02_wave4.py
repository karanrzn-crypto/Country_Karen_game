#!/usr/bin/env python3
"""Update roadmap workbook: P02 wave-4 — dedicated UIX harness for the two
remaining P02 tasks (WBS-038031/038032) run with EXACT acceptance parameters;
status -> BLOCKED (reason in Problems column) because the final verdict per
PRF#hardware needs a real GPU + Electron window on the target-class (Iris Xe)
machine, and the user stated they cannot operate the laptop (2026-12-25).

Wave 4 (2026-12-25, session after the deployment fix):
  - packages/render-map/spikes/maplibre/uix-gates.{html,page.js,ts} built:
    038031 = 4000 polygons + 2000 dynamic symbols, 3x60 s; 038032 = 100
    recolour batches of 4500 provinces + histogram.
  - FULL run recorded: bench.json (median 0.94 fps FAIL pre-reference;
    runs 0.94/0.90/0.98) and recolour.json (p95 1.0 ms <= 16 PASS
    pre-reference; median 0.6 ms; histogram 92/7/1).
  - gates:all fixed: && chain stopped at the first FAIL verdict; now runs
    every gate via scripts/run-p02-gates.sh (+ new gates:maplibre-uix) and
    archives the log to packages/tools/perf/artifacts/gate-suite.log.
  - docs/release/p02-feasibility-record.md updated (dedicated-harness rows).
"""
from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

BLOCK_REASON = (
    "مسدود بر اجرای ماشین مرجع: طبق PRF#hardware بنچمارک رندر نیازمند GPU واقعی + پنجرهٔ Electron "
    "روی کلاس Iris Xe است؛ کاربر ۲۰۲۶-۱۲-۲۵ اعلام کرد قادر به اجرای لپ‌تاپ نیست. "
    "رفع مسدودی: در ریشهٔ مخزن روی ماشین مرجع «npm install && npm run gates:all»"
)

EVIDENCE = {
    "WBS-038031": (
        "هارنس اختصاصی با پارامتر دقیق پذیرش ساخته و اجرا شد: "
        "packages/render-map/spikes/maplibre/uix-gates.ts + artifacts/bench.json — "
        "۴٬۰۰۰ چندضلعی (زیرمجموعهٔ قطعی جهان ساختگی ۴٬۵۰۰استانی؛ افشا در protocol) + ۲٬۰۰۰ نماد داینامیک "
        "به‌روزشده در هر فریم (بدترین حالت) + پن آهسته، ۳×۶۰s: میانه ۰٫۹۴fps (اجراها ۰٫۹۴/۰٫۹۰/۰٫۹۸) — "
        "FAIL صریح با عدد در SwiftShader؛ setData ۲٬۰۰۰ نماد ۰٫۳ms؛ چک‌سام قطعیت پاس "
        "(۴۰۰۰ چندضلعی/۲۰۰۰ نماد/۱۷۳ کشور کامل)؛ محیط pre-reference طبق PRF#gates ثبت شد؛ "
        "هم‌ساز با اجرای ۴٬۵۰۰چندضلعی قبلی (۰٫۸۲fps). رأی نهایی طبق PRF#hardware نیازمند GPU واقعی + "
        "پنجرهٔ Electron روی کلاس Iris Xe؛ مسیر آماده: npm run gates:maplibre-uix (بازنویسی bench.json)"
    ),
    "WBS-038032": (
        "هارنس اختصاصی با پارامتر دقیق پذیرش ساخته و اجرا شد: "
        "packages/render-map/spikes/maplibre/artifacts/recolour.json — "
        "۱۰۰ اجرای رنگ‌آمیزی ۴٬۵۰۰ استان (هر اجرا = ۴٬۵۰۰ فراخوانی setFeatureState، مسیر setLayerColors): "
        "p95=۱٫۰ms ≤ ۱۶ms (PASS pre-reference)، میانه ۰٫۶ms، بیشینه ۲۶٫۵ms (۱ پرت‌گردی)؛ "
        "هیستوگرام ۱۰۰ اجرا با سطل ۰٫۵ms ثبت شد (۹۲ اجرا ۰٫۵–۱ms، ۷ اجرا ۱–۱٫۵ms، ۱ پرت ۲۶٫۵–۲۷ms)؛ "
        "ایزوله‌سازی فریم: فریم رنگ‌آمیزی ۱۶٫۷ms برابر فریم بیکار؛ مسیر CPU-بنیان است و سیگنال قوی "
        "انتقال‌پذیری دارد (۱۶× زیر بودجه). رأی نهایی طبق متن پذیرش نیازمند اجرای کلاس مرجع؛ "
        "مسیر آماده: npm run gates:maplibre-uix (بازنویسی recolour.json)"
    ),
}

wb = load_workbook(PATH)
ws = wb["02_WBS_MASTER"]
rows = list(ws.iter_rows())
def col(letter): return column_index_from_string(letter) - 1

updated = 0
for r in rows[1:]:
    wbs = r[col("A")].value
    if wbs in EVIDENCE:
        r[col("B")].value = "⛔ BLOCKED"
        r[col("C")].value = "☐"                       # not done — tick stays open
        r[col("V")].value = EVIDENCE[wbs]
        r[col("X")].value = BLOCK_REASON
        updated += 1

print(f"P02 wave-4 tasks set BLOCKED-with-evidence: {updated} (expected {len(EVIDENCE)})")

# changelog entry
cl = wb["12_CHANGELOG"]
last = max(row[0].row for row in cl.iter_rows() if row[0].value)
cl.cell(row=last + 1, column=1, value="CHG-011")
cl.cell(row=last + 1, column=2, value="2026-12-25")
cl.cell(row=last + 1, column=3, value="v1.3")
cl.cell(row=last + 1, column=4, value="Phase execution record")
cl.cell(row=last + 1, column=5, value=(
    "P02 wave 4: dedicated harness for the 2 remaining tasks (WBS-038031/038032) built and run with the "
    "EXACT acceptance parameters (uix-gates.ts: 4000 polygons + 2000 dynamic symbols 3x60s -> bench.json "
    "median 0.94 fps FAIL pre-reference, runs 0.94/0.90/0.98; 100 recolour batches of 4500 provinces + "
    "0.5ms histogram -> recolour.json p95 1.0 ms <= 16 PASS pre-reference, median 0.6 ms, 92/7/1 bins). "
    "Statuses -> BLOCKED with reason: final verdicts per PRF#hardware need real-GPU + Electron window on the "
    "Iris Xe class machine; user stated they cannot run the laptop. gates:all chain bug fixed (&& stopped at "
    "first FAIL verdict; now scripts/run-p02-gates.sh runs every gate incl. new gates:maplibre-uix and archives "
    "gate-suite.log). p02-feasibility-record.md updated. P02 remains 46/48 counted; 2 blocked-on-reference."
))
cl.cell(row=last + 1, column=7, value=(
    "User message 2026-12-25: «من بلد نیستم چیزی اگر این دو تا رو انجام ندی چیزی میشه؟» — user cannot operate "
    "the reference laptop; everything achievable in-sandbox was executed and recorded; unblock path is one command."
))
cl.cell(row=last + 1, column=8, value="Builder agent (session)")
cl.cell(row=last + 1, column=9, value="Applied")

wb.calculation.fullCalcOnLoad = True
wb.save(PATH)
print("saved", PATH)

# verify
wb2 = load_workbook(PATH)
ws2 = wb2["02_WBS_MASTER"]
from collections import Counter
st = Counter(); p02 = []
bad = []
for r in ws2.iter_rows(min_row=2, values_only=True):
    if r[0] and str(r[0]).startswith("WBS-"):
        st[r[1]] += 1
        if r[5] == "P02":
            p02.append((r[0], r[1], r[2], bool(r[21]), str(r[23] or "")[:30]))
            if r[1] == "⛔ BLOCKED" and (r[2] != "☐" or not r[23]):
                bad.append(r[0])
print("status distribution:", dict(st))
print("P02 rows:")
for x in p02[-2:]: print("  ", x)
print("rows failing BLOCKED rule:", bad or "NONE")
