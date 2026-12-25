# 17_EVIDENCE_POLICY (23 data rows)

Topic | Rule / description

Evidence code UT | گزارش آزمون واحد (Vitest) با نام آزمون و شمار گذر/شکست

Evidence code PT | گزارش آزمون ویژگی‌محور (fast-check) با seed و شمار نمونه

Evidence code GR | مقایسه‌ی هش بازپخش/فایل طلایی (golden) با مقدار مرجع

Evidence code IT | گزارش آزمون تجمیعی میان‌سیستمی

Evidence code LR | گزارش اجرای بلندمدت (چنددهه) با معیارهای سلامت جهان

Evidence code PB | خروجی بنچمارک عملکرد (JSON) روی سخت‌افزار هدف

Evidence code SS | اسکرین‌شات با شناسه‌ی سناریو/وضعیت

Evidence code E2E | ردیابی آزمون E2E (Playwright) برای جریان کاربر

Evidence code RV | بازبینی مستقل با چک‌لیست امضاشده

Evidence code DA | ممیزی داده (گزارش اعتبارسنج/منبع/اطمینان)

Evidence code DOC | سند/مشخصات در مخزن با چک‌لیست کامل

Evidence code LG | گزارش/لاگ ساخت‌یافته‌ی اجرا

Evidence code BA | مقایسه‌ی قبل/بعد با داده‌ی عددی

Evidence code MAN | گام‌های دستی ثبت‌شده با شواهد تصویری

Tick rule 1 | Tick a task ☑ only when real work was done and its output exists.

Tick rule 2 | The acceptance criterion was actually checked, with the result recorded.

Tick rule 3 | The tests named in the verification method passed, and their results are recorded.

Tick rule 4 | Evidence (file path, commit, report, screenshot, log) is written in the Evidence column. A tick without evidence is not counted.

Tick rule 5 | For High (H) and Critical (C) risk tasks an independent review ☑ is also required; the implementer cannot approve their own work.

Counted as complete | Status = ☑ COMPLETED & VERIFIED AND Done = ☑ AND Evidence not empty AND (risk not H/C OR Independent review = ☑). Only these tasks move the dashboard.

Never inflate progress | Partial work stays ◐ IN PROGRESS. A failed check moves the task to ↻ REWORK REQUIRED, not to completed. Blocked work states the reason in Problems.

IDs | Never rewrite or reuse IDs. A new task gets a new ID and a row in 12_CHANGELOG.

Agent handoff template | TASK HANDOFF TEMPLATE (copy per task)
Task: <WBS ID> <title>
Context: phase / milestone / system; prerequisites (all must be counted done)
Goal and boundaries: <description>; what is NOT included
Inputs to read: docs/spec/<SYSTEM>.md, referenced DEC/AUTO decisions, prerequisite outputs
Expected output: <output>
Acceptance criterion (measurable): <criterion>
Verification: <method + evidence codes>
Constraints: never change an explicit user decision (DEC-*); respect determinism rules; no scope growth
Report back: files changed, tests run with results, evidence links, problems, proposed follow-up tasks (as proposals; new IDs only through the changelog)
Rule: the implementer never self-approves High/Critical-risk work; request independent review.
