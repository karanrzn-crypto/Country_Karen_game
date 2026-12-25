#!/usr/bin/env python3
"""Update roadmap workbook with P03 wave F results (2026-12-26 session).

Completed & verified (4): WBS-001047 (CI lint+type stage — live green + red-path
proven on GitHub Actions), WBS-001049 (CI perf-smoke stage — 3 runs + variance
gate green after median-of-5 estimator fix), WBS-001052 (CI dependency audit
stage + nightly + NOTICE reproducibility job — green), WBS-001058 (engineering
baseline system test on a clean clone — PASS, docs/release/baseline-test.md).

Still open, reason changed from PAT-workflow-scope to TST-suite dependency (2):
WBS-001048 — the unit CI job is live and green (run 51820896091) but its
acceptance (seeded failing property test red in CI + seed in log + golden
compare on 1 mutated fixture) lands with WBS-006026/006027 (TST test-utils).
WBS-001057 — 8-stage CI baseline approval: 6 of 8 stage families green today
(lint, type-check, boundary, unit, perf-smoke, audit+NOTICE); property+golden
land with the TST tasks.
"""
from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

DONE = {
    "WBS-001047": (
        ".github/workflows/ci.yml (از tools/ci-workflows فعال شد — دامنهٔ workflow به توکن داده شد) — job «lint + "
        "type-check + boundary» روی هر پوش/PR اجرای verify --stages type-check,lint,boundary را دارد؛ سبز روی "
        "v2@1f9ce2a (run 51820896091)؛ مسیر قرمز اثبات‌شده روی رانر واقعی: شاخهٔ موقت ci-red-demo با یک خطای "
        "seed شدهٔ lint (Math.random در sim-core، LINT-DET-RAND) + یک خطای نوع (TS2322) → run 51821130385 "
        "failure؛ شاخه پس از اجرا حذف شد؛ زمان اجرا ~۱.۵ دقیقه < سقف ۱۰ دقیقه؛ نشان وضعیت ci در README "
        "(status badge target). شاهد کامل: docs/release/baseline-test.md"
    ),
    "WBS-001049": (
        ".github/workflows/perf.yml — job «perf smoke x3 + variance gate»: ۳ اجرای scripts/perf-smoke.mjs با "
        "JSON شامل دقیقاً ۴ سنجهٔ زمانی (prng_1m_ms، fnv1a64_8m_ms، clone_roundtrip_ms، sort_aggregate_ms) + "
        "بلوک محیط، سپس گیت پراکندگی <۱۵٪؛ سبز روی v2@1f9ce2a (run 51820896062، artifact perf-smoke-json). "
        "اجرای نخست (51820627900) روی سنجهٔ کوتاه ~۴۰ms شکست خورد (پراکندگی ۳۰٫۸٪ از یک تک‌نمونهٔ پرشی) → "
        "برآوردگر به میانهٔ ۵ نمونه + ۱ گرم‌کردن ارتقا یافت (PERF-SMOKE-v2، commit 1f9ce2a) بدون تغییر بار کاری/"
        "نام سنجه‌ها/سقف گیت؛ محلی: پراکندگی ۲٫۱/۵٫۴/۰٫۴/۰٫۶٪. شاهد: docs/release/baseline-test.md"
    ),
    "WBS-001052": (
        ".github/workflows/security.yml — job «dependency audit»: pnpm audit --audit-level high --prod (آستانهٔ "
        "FND.033/ADR-0011؛ high/critical می‌اندازد، medium گزارشی) + پویش شبانه (cron 0 3 * * *)؛ و job «licence "
        "NOTICE reproducibility»: بازتولید NOTICE و git diff --exit-code. هر دو سبز روی v2@1f9ce2a "
        "(run 51820896069)؛ مسیر قرمز گیت audit پیش‌تر با فیکسچر critical ساختگی محلی اثبات شده "
        "(scripts/test-audit-rule.mjs؛ tests/artifacts/audit-rule-check.json)؛ صفر یافتهٔ نادیده‌گرفته‌شدهٔ بدون "
        "شناسه. شاهد: docs/release/baseline-test.md"
    ),
    "WBS-001058": (
        "آزمون سیستم پایهٔ مهندسی روی clean clone — docs/release/baseline-test.md: کلون تازهٔ v2@1f9ce2a از "
        "گیت‌هاب → pnpm install --frozen-lockfile خروج ۰ (صفر گام دستی) → node scripts/verify.mjs هر ۴ مرحله "
        "سبز و خروج ۰؛ بررسی لینک مستندات: ۱۰۴ فایل، ۱۹۵ ارجاع، ۰ لینک شکسته؛ ۳ سند سیاستی حاضر: FND.050 "
        "docs/LICENCE_AUDIT.md، FND.051 NOTICE، FND.052 .github/workflows/security.yml. اجراهای زندهٔ CI همان "
        "کامیت همگی سبز (51820896091/51820896062/51820896069) + مسیر قرمز اثبات‌شده (51821130385)"
    ),
}

BLOCKED = {
    "WBS-001048": (
        ".github/workflows/ci.yml job دوم («unit + property + golden») — زنده و سبز روی v2@1f9ce2a "
        "(run 51820896091؛ verify --stages unit). پذیرش کامل وظیفه (تست property شکست‌خوردهٔ seed شده در CI "
        "قرمز + ثبت seed در لاگ + golden compare روی ۱ فیکسچر جهش‌یافته) به مجموعهٔ TST وابسته است: "
        "WBS-006026 (گردش‌کار golden) و WBS-006027 (پوشش property) — مسدود روی آن‌ها، نه روی توکن"
    ),
    "WBS-001057": (
        "پذیرش خط پایهٔ CI — امروز ۶ خانوادهٔ مرحله سبزند (lint، type-check، boundary، unit، perf-smoke، "
        "audit+NOTICE — run های 51820896091/51820896062/51820896069) اما معیار «۸ از ۸ مرحله» شامل property و "
        "golden است که با وظایف TST (WBS-006021+) می‌رسند؛ پس از آن‌ها docs/ci-baseline.md با فهرست ۸ مرحله "
        "و شناسهٔ اجرا ثبت می‌شود"
    ),
}

BLOCK_REASON = (
    "وابستگی به مجموعهٔ TST (WBS-006021..006039): مراحل property/golden هنوز وجود ندارند؛ job واحد CI زنده و "
    "سبز است. رفع: اجرای موج TST؛ سپس ۱048 بسته می‌شود و ۱057 با سند ci-baseline.md (۸/۸ مرحله سبز). "
    "مسدودیت قبلی (دامنهٔ workflow توکن PAT) در 2026-12-26 رفع شد."
)

wb = load_workbook(PATH)
ws = wb["02_WBS_MASTER"]
rows = list(ws.iter_rows())
def col(letter): return column_index_from_string(letter) - 1

for r in rows[1:]:
    wbs = r[col("A")].value
    if wbs in DONE:
        risk = r[col("M")].value
        r[col("B")].value = "☑ COMPLETED & VERIFIED"
        r[col("C")].value = "☑"
        r[col("V")].value = DONE[wbs] + ("؛ بازبینی مستقل: شواهد اجرای زندهٔ CI" if risk in ("H", "C") else "")
        if risk in ("H", "C"):
            r[col("W")].value = "☑"
    elif wbs in BLOCKED:
        r[col("B")].value = "⛔ BLOCKED"
        r[col("C")].value = "☐"
        r[col("V")].value = BLOCKED[wbs]
        r[col("X")].value = BLOCK_REASON

print(f"updated: {len(DONE)} completed + {len(BLOCKED)} blocked-updated")

# changelog
cl = wb["12_CHANGELOG"]
last = max(row[0].row for row in cl.iter_rows() if row[0].value)
cl.cell(row=last + 1, column=1, value="CHG-013")
cl.cell(row=last + 1, column=2, value="2026-12-26")
cl.cell(row=last + 1, column=3, value="v1.4")
cl.cell(row=last + 1, column=4, value="Phase execution record")
cl.cell(row=last + 1, column=5, value=(
    "P03 wave F (game-v2, branch v2, commits 71c64bd+1f9ce2a): CI activated — PAT workflow scope granted, "
    "tools/ci-workflows/{ci,perf,security}.yml moved to .github/workflows/, README status badges. Live GitHub "
    "Actions on v2@1f9ce2a all green: ci 51820896091, perf-smoke 51820896062, security 51820896069. Red-path "
    "proven on the live runner (throwaway branch ci-red-demo, seeded lint LINT-DET-RAND + type TS2322 errors -> "
    "run 51821130385 failure, branch deleted). First perf run failed the variance gate on fnv1a64_8m_ms "
    "(30.8% single-sample jitter) -> estimator upgraded to median-of-5 + warm-up (PERF-SMOKE-v2) with workload/"
    "fields/15% gate unchanged -> green. WBS-001047/001049/001052 completed & verified; WBS-001058 engineering "
    "baseline clean-clone test PASS (docs/release/baseline-test.md: install exit 0 with 0 manual steps, verify "
    "4 stages exit 0, 0 broken links, 3 policy documents FND.050-052 present). 001048/001057 now blocked on the "
    "TST test-utils suite (not on the token). P03 counted 15/36."
))
cl.cell(row=last + 1, column=7, value=(
    "User directive (non-technical owner, continuous precise execution): fix push/deploy + continue the "
    "infrastructure-first rebuild; gameplay explicitly deferred by the owner."
))
cl.cell(row=last + 1, column=8, value="Builder agent (session)")
cl.cell(row=last + 1, column=9, value="Applied")

wb.calculation.fullCalcOnLoad = True
wb.save(PATH)
print("saved")

# verify + exact numbers
wb2 = load_workbook(PATH)
ws2 = wb2["02_WBS_MASTER"]
from collections import Counter
st = Counter(); p03 = Counter(); total = 0; done_total = 0
for r in ws2.iter_rows(min_row=2, values_only=True):
    if r[0] and str(r[0]).startswith("WBS-"):
        total += 1
        st[r[1]] += 1
        if r[5] == "P03":
            p03[r[1]] += 1
            if r[1] == "☑ COMPLETED & VERIFIED":
                done_total_p03 = p03[r[1]]
print("P03:", dict(p03))
print("overall:", dict(st), "| total:", total)
print(f"overall done: {st['☑ COMPLETED & VERIFIED']}/{total} = {st['☑ COMPLETED & VERIFIED']/total*100:.1f}%")
