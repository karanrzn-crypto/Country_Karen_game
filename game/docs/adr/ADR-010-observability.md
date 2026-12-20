# ADR-010 — مشخصات رصدپذیری (ARC-010)

## تصمیم
سه لایهٔ رصد، همگی بدون وابستگی خارجی:

1. **درون‌بازی**: `s.perfMs` (مدت آخرین تیک)، `perfOverlay` در تنظیمات، مرکز اعلان‌ها با سطح‌بندی sev.
2. **خودآزمون HTTP**: `GET /api/selftest` — ۵ سناریوی ۲۰ ساله + ناورداها + قطعیت + گزارش اعتبارسنجی سناریو + تست‌های لایهٔ sim؛ خروجی JSON با `ok` بولی.
3. **CLI تست**: `npx tsx src/game/sim/tests.ts` — ۳۹+ تست نامتغیرمحور با کد خروج غیرصفر در شکست (برای CI).

## سنجه‌های کلیدی که همیشه جمع می‌شوند
`avgTickMs`، `totalAnomalies`، `simTests.pass/total`، `scenario.errors.length`، `determinism.identical`.

## پیامد
- هر CI می‌تواند فقط با `curl /api/selftest` سلامت کل بازی را قضاوت کند.
