# اسپایک KRN-006 — پیام‌رسانی Worker↔UI در مقیاس جهان (WBS-002051)

- **وضعیت:** اجراشده (sandbox headless؛ اجرای مرجع: صف ویندوز) — **تاریخ:** 2026-12-25
- **کد/خروجی:** `spikes/worker-messaging/bench.ts` → `spikes/worker-messaging/bench.json`
- **محیط:** Linux x64 sandbox (کلاس PRF#hardware نیست؛ اعداد مطلق indicative)

## نتیجه

| گیت (proposed) | اندازه‌گیری‌شده | رأی |
|---|---|---|
| رفت‌وبرگشت snapshot کامل (۴٬۵۰۰ استان، بافر transferable) ≤ ۱۰۰ms | **۰٫۲۵۴ms** میانه | **PASS** |
| رفت‌وبرگشت دلتای ۵۰۰ استان تغییرکرده ≤ ۱۰ms | **۰٫۰۶۰ms** میانه | **PASS** |
| انسداد رشتهٔ اصلی ≤ ۴ms بر فریم در ۶۰FPS | **۰٫۰۲۵ms** p95 | **PASS** |

## تصمیم

**GO با structured clone + transferable buffers؛ SharedArrayBuffer لازم نیست.** هر سه گیت با حاشیهٔ >۱۶۰× برآورده شد؛ بنابراین مالکیت حالت یک‌رختی در Worker حفظ می‌شود (ADR-0003، DET-R6) و پیچیدگی SAB (نیاز به crossOriginIsolation در Electron و قفل‌گذاری دستی) به‌کل حذف می‌شود. این تصمیم در رکورد امکان‌سنجی PRF (WBS-005014) نهایی می‌شود.
