#!/usr/bin/env python3
"""Update roadmap workbook with P03 waves A-E results (2026-12-25 session).

Completed & verified (11): 001042/001043/001050/001053/001054/001055/001056/
001044/001045/001046/001051 — all evidence-backed; independent review
P03-RV-1 (separate agent, no share in production): 9 PASS / 2 CONDITIONAL /
0 FAIL; every CONDITIONAL + integrity flag fixed in-session and re-verified
(verify 4 stages green, lint clean, 0 broken doc links).

Blocked on external access (4): 001047/001048/001049/001052 — workflows are
complete and locally verified but the repo PAT lacks the `workflow` scope, so
GitHub rejects pushing .github/workflows/* ; parked in tools/ci-workflows/
with a one-step unblock path.
"""
from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string

PATH = "/home/z/my-project/game-v2/docs/plan/Game_Roadmap_latest.xlsx"

DONE = {
    "WBS-001042": (
        "docs/CODING_STANDARDS.md — ۱۴ قاعدهٔ شماره‌دار (CS-01..CS-14 ≥ ۱۲)؛ جدول قاعده←بررسی هر قاعده را "
        "به دقیقاً یک شناسهٔ بررسی وصل می‌کند (صفر قاعده بدون بررسی)؛ CS-02 زبان انگلیسی کد/کامنت/کامیت را "
        "الزام می‌کند؛ قواعد کلیدی spec: no-Date در هسته (CS-05)، قواعد بازبینی کد پرریسک (CS-11)؛ بخش ۳ "
        " اقلام RV-DOC-01/RV-CMT-01/RV-CONTRACT-01 را تعریف و بخش ۴ یادداشت استفادهٔ verify را دارد. "
        "بازبینی مستقل: P03-RV-1 PASS"
    ),
    "WBS-001043": (
        "سیستم مستندات — docs/spec/_template.md (۱۶ سرفصل، از WBS-001006) + docs/adr/_template.md جدید "
        "(زمینه/تصمیم/گزینه‌ها/پیامدها/الزامات اعتبارسنجی + قواعد قالب) + ایندکس docs/adr/README.md "
        "(۱۲ ADR شماره‌دار + ۴ رکورد اسپایک ایندکس‌شده) + لینک‌چکر scripts/check-docs-links.mjs: "
        "۱۰۴ فایل مارک‌داون، ۱۹۰ ارجاع داخلی، ۰ لینک شکسته (۴ ارجاع رو-به-جلو با وظیفهٔ ایجادکننده در "
        "scripts/doc-link-allowlist.json ردیابی می‌شوند)؛ ارجاع اشتباه changangelog و اسکریپت parse_roadmap.py "
        "به مخزن آورده شد. بازبینی مستقل: P03-RV-1 PASS"
    ),
    "WBS-001050": (
        "docs/LICENCE_AUDIT.md — دقیقاً ۵ گام هرکدام با مالک و خروجی شواهد‌دار (صفر گام بدون خروجی؛ "
        "جدول ۵ردیفی)؛ قالب رکورد دقیقاً ۶ فیلد شماره‌گذاری‌شده (audit-id، source مرکب با sha256، licence، "
        "verdict، reviewer، date)؛ رجیستر خالی docs/release/licence-audit-registry.md با همان ۶ ستون؛ "
        "تطبیق با جدول ۸مدخلی ADR-0010. بازبینی مستقل: P03-RV-1 CONDITIONAL (شمار فیلدها) — اصلاح همان نشست اعمال شد"
    ),
    "WBS-001053": (
        "docs/DIAGNOSTICS.md — فهرست بستهٔ تشخیصی ۷ مورد (≥ ۶) هرکدام با وضعیت حذف اطلاعات شخصی "
        "(جدول ستون وضعیت)؛ صفر مسیر بارگذاری خودکار (AUTO-061 صراحتاً ارجاع؛ استثنای تنها = بررسی دستی "
        "به‌روزرسانی با کنترل کاربر طبق ADR-0011)؛ قواعد حذف برای POSIX/Windows + اعتبارسنجی دوباره پس از فیلتر. "
        "بازبینی مستقل: P03-RV-1 PASS"
    ),
    "WBS-001054": (
        "docs/ISSUES.md — مقیاس شدت ۴ سطح (S1..S4) هرکدام با دقیقاً یک مثال یکتا و یک قاعدهٔ پاسخ (جدول)؛ "
        "رجکس شناسه صریح و سازگار با نمونه‌های خود سند (^^(BUG|DES|PERF)-۲رقم سال+۳رقم ترتیب$)؛ قاعدهٔ "
        "آزمون رگرسیون الزامی برای هر باگ S1..S3 (AUTO-059؛ regression-<id>.test.ts قرمز-آبی). "
        "بازبینی مستقل: P03-RV-1 CONDITIONAL (رجکس با نمونه‌ها ناسازگار بود) — اصلاح همان نشست اعمال شد"
    ),
    "WBS-001055": (
        "docs/DESIGN_REVIEW.md — فرایند اعمال چک‌لیست ۱۵بندی: هر ۱۵ مورد با شناسهٔ AX.C01..C15 نام‌برده "
        "(صفر مورد بدون مجری؛ جدول مجری+فیلد رکورد)؛ محتوا از docs/spec/INT.md §checklist-method ارجاع "
        "می‌شود نه بازتعریف؛ دو نقطهٔ اعمال + قالب امضای ۳فیلدی همان INT. بازبینی مستقل: P03-RV-1 PASS (تطبیق موضوع‌به‌موضوع با INT تأیید شد)"
    ),
    "WBS-001056": (
        "اسکافولد pnpm monorepo — pnpm-workspace.yaml دقیقاً ۷ عضو ADR-0002 (apps/desktop + شش packages)؛ "
        "هر ۷ پوسته package.json + tsconfig extends پایه دارد؛ مهاجرت npm→pnpm (packageManager pnpm@12.30.1؛ "
        "lockfile pnpm قفل‌شده؛ فقط esbuild مجاز به اسکریپت نصب)؛ pnpm install روی clean clone خروجی ۰ "
        "(تست /tmp/clean-clone)؛ صفر وابستگی خارج از مجموعهٔ پین‌شده — scripts/check-workspace.mjs PASS "
        "(۷ عضو، ماتریس تمیز، فقط نسخهٔ دقیق)؛ رگرسیون گیت مرورگری زیر node_modules جدید pnpm سبز. "
        "بازبینی مستقل: P03-RV-1 PASS (تطبیق سطر-به-سطر ماتریس ADR-0002 تأیید شد)"
    ),
    "WBS-001044": (
        "tsconfig.base.json strict=true (+noUncheckedIndexedAccess/exactOptionalPropertyTypes/noUnusedLocals) "
        "+ eslint.config.js — قواعد قطعیت: LINT-DET-DATE (Date/performance/timers ممنوع در sim-core/contracts/"
        "data-scenario) و LINT-DET-RAND (Math.random ممنوع) روی ۲ فیکسچر تخلف seed شده شلیک می‌کنند و "
        "فیکسچر پاک صفر خطا دارد (scripts/test-lint-rules.mjs: ۳ PASS؛ لاگ tests/artifacts/lint-rule-check.json)؛ "
        "کل درخت لینت تمیز. پارسر TS بر پایهٔ babel (typescript-eslint 8.77.0 با پین TS 7.1.2 ناسازگار است — "
        "تعلیق ثبت‌شده در ADR-0001؛ کشف متغیر تعریف‌نشده بر عهدهٔ tsc). بازبینی مستقل: P03-RV-1 PASS "
        "(اجرای واقعی فیکسچرها؛ ورودی‌های واقعی نه ساختگی)"
    ),
    "WBS-001045": (
        ".dependency-cruiser.cjs — دقیقاً ۲۷ قانون یال ممنوعهٔ ماتریس ADR-0002 (MONO-E01..E27؛ تولید برنامه‌ای "
        "با ادعای شمارش ۲۷ در خود فایل)؛ ۳ فیکسچر تخلف (ui→sim-core، ui→data-scenario، render-map→ui) شناسایی "
        "و ۲ فیکسچر پاک (ui→contracts، render-map→contracts) بدون مثبت کاذب (scripts/test-boundary-rules.mjs "
        "PASS؛ لاگ tests/artifacts/boundary-rule-check.json). بازبینی مستقل: P03-RV-1 PASS (تطبیق ۷ سطر ماتریس)"
    ),
    "WBS-001046": (
        "scripts/verify.mjs + package.json «verify» — ۴ مرحله در ترتیب ثابت (type-check، lint، boundary، unit)؛ "
        "تست scripts/test-verify.mjs: شکست seed شده در هر ۴ مرحله خروجی غیرصفر می‌دهد (نوع ۲/۱/۱/۱) و "
        "اجراهای پاک صفر — seed مرزی حالا در خود مرحلهٔ boundary می‌گیرد (MONO-E03)؛ یادداشت استفادهٔ "
        "verify در CODING_STANDARDS §4؛ انتخاب مرحله با --stages برای job های CI. "
        "بازبینی مستقل: P03-RV-1 PASS + پرچم ضعف seed مرزی همان نشست رفع و re-verify شد"
    ),
    "WBS-001051": (
        "tools/notice/generate-notice.mjs + NOTICE تولیدشده — فیکسچر seed شده ۳ بسته + ۱ دارایی = دقیقاً "
        "۴ مدخل؛ فیلد مجوز غایب = خروجی غیرصفر و بدون نوشتن فایل (صفر مدخل بدون مجوز)؛ بازتولیدپذیری "
        "LIC-002 (دو اجرا بایت‌به‌بایت یکسان، sha256 ثبت) — scripts/test-notice-generator.mjs ۵ PASS؛ "
        "اجرای زنده: ۲۰۵ مدخل وابستگی با مجوز + ۴۵ باینری پلتفرمی اختیاری صادقانه رد و فهرست‌شده؛ "
        "سرصفحهٔ GENERATED/بدون ویرایش دستی. بازبینی مستقل: P03-RV-1 PASS"
    ),
}

BLOCKED = {
    "WBS-001047": (
        "tools/ci-workflows/ci.yml — کامل و هر مرحله‌اش محلی سبز است (verify --stages type-check,lint,boundary)؛ "
        "پوش ناموفق: توکن PAT مخزن دامنهٔ workflow ندارد و GitHub فایل‌های .github/workflows/* را رد می‌کند "
        "(خطای صریح push). مسدود تا اعطای دامنه؛ راه‌حل یک‌قدمی در tools/ci-workflows/README.md"
    ),
    "WBS-001048": (
        "tools/ci-workflows/ci.yml (job دوم) — آماده؛ همان مسدودی WBS-001047 (دامنهٔ workflow توکن)؛ "
        "به‌علاوه پذیرش کاملش به suite های property/golden وظایف TST (006021+) نیاز دارد که هنوز شروع نشده‌اند"
    ),
    "WBS-001049": (
        "tools/ci-workflows/perf.yml + scripts/perf-smoke.mjs — بنچمارک ثابت ۴ سنجه + بلوک محیط آماده و محلی "
        "تأییدشده (۳ اجرا، پراکندگی ۱٫۲–۳٫۴٪ < سقف ۱۵٪ proposed)؛ همان مسدودی دامنهٔ workflow توکن"
    ),
    "WBS-001052": (
        "tools/ci-workflows/security.yml + scripts/test-audit-rule.mjs — گیت پویش (pnpm audit --audit-level high "
        "طبق آستانهٔ ADR-0011) محلی تأییدشده: فیکسچر critical ساختگی (node-serialize) job را می‌اندازد، "
        "مخزن پاک می‌گذرد؛ همان مسدودی دامنهٔ workflow توکن"
    ),
}

BLOCK_REASON = (
    "مسدود بر دامنهٔ workflow توکن PAT: GitHub پوش فایل‌های .github/workflows/* را بدون این دامنه رد می‌کند "
    "(خطای صریح). رفع: GitHub → Settings → Developer settings → Personal access tokens → فعال‌کردن workflow "
    "برای توکن؛ سپس طبق tools/ci-workflows/README.md یک mv + commit + push. فایل‌ها کامل و محلی تأییدشده‌اند."
)

REVIEW = "P03-RV-1"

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
        r[col("V")].value = DONE[wbs] + ("؛ بازبینی مستقل: " + REVIEW if risk in ("H", "C") else "")
        if risk in ("H", "C"):
            r[col("W")].value = "☑"
    elif wbs in BLOCKED:
        r[col("B")].value = "⛔ BLOCKED"
        r[col("C")].value = "☐"
        r[col("V")].value = BLOCKED[wbs]
        r[col("X")].value = BLOCK_REASON

print(f"updated: {len(DONE)} completed + {len(BLOCKED)} blocked")

# changelog
cl = wb["12_CHANGELOG"]
last = max(row[0].row for row in cl.iter_rows() if row[0].value)
cl.cell(row=last + 1, column=1, value="CHG-012")
cl.cell(row=last + 1, column=2, value="2026-12-25")
cl.cell(row=last + 1, column=3, value="v1.3")
cl.cell(row=last + 1, column=4, value="Phase execution record")
cl.cell(row=last + 1, column=5, value=(
    "P03 waves A-E (in repo game-v2, branch v2): 11 tasks completed & verified + 4 blocked on PAT workflow scope. "
    "Waves A+B policy/docs: CODING_STANDARDS (14 rules x check ids), LICENCE_AUDIT (5 steps, 6-field record), "
    "DIAGNOSTICS (7 bundle items, zero upload), ISSUES conventions, DESIGN_REVIEW AX.C01-C15 process, ADR template "
    "+ doc link checker (104 files, 0 broken). Wave C: pnpm monorepo scaffold (7 ADR-0002 members, npm->pnpm "
    "migration, clean-clone install exit 0, structure test). Wave D: strict TS base + ESLint determinism rules "
    "(2 seeded violations fire, clean 0 errors; babel TS parser, typescript-eslint deferral tracked), "
    "dependency-cruiser 27 forbidden edges (3 violations detected, 2 clean pass), verify script 4 fixed stages "
    "(4/4 seeded failures non-zero, clean 0). Wave E: perf-smoke (4 timings + env, 3-run spread 1.2-3.4%), "
    "audit gate test (seeded critical fixture fails), NOTICE generator (205 live entries, LIC-002 reproducible) "
    "+ CI workflows ci/perf/security COMPLETE but parked in tools/ci-workflows/ — PAT lacks workflow scope so "
    "GitHub rejects .github/workflows/* pushes; one-step unblock documented. Independent review P03-RV-1 "
    "(separate agent): 9 PASS / 2 CONDITIONAL / 0 FAIL; all conditionals + integrity flags fixed in-session "
    "(LICENCE_AUDIT field count, ISSUES regex, CODING_STANDARDS table wiring, boundary seed now fails in the "
    "boundary stage itself, spike records indexed) and re-verified green."
))
cl.cell(row=last + 1, column=7, value=(
    "User directive 2026-12-25 «بشین با دقت تمام گام هارا انجام بده با دقت تمام» + «من بلد نیستم…» — continuous "
    "precise execution; blockers recorded with one-step unblock paths instead of stopping."
))
cl.cell(row=last + 1, column=8, value="Builder agent (session)")
cl.cell(row=last + 1, column=9, value="Applied")

wb.calculation.fullCalcOnLoad = True
wb.save(PATH)
print("saved")

# verify
wb2 = load_workbook(PATH)
ws2 = wb2["02_WBS_MASTER"]
from collections import Counter
st = Counter(); p03 = []
for r in ws2.iter_rows(min_row=2, values_only=True):
    if r[0] and str(r[0]).startswith("WBS-") and r[5] == "P03":
        st[r[1]] += 1
        p03.append((r[0], r[1]))
print("P03 status:", dict(st))
overall = Counter()
for r in ws2.iter_rows(min_row=2, values_only=True):
    if r[0] and str(r[0]).startswith("WBS-"):
        overall[r[1]] += 1
print("overall:", dict(overall))
