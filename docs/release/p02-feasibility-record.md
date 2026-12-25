# P02 Feasibility Record — UIX gates & pinned versions (WBS-038038)

- **تاریخ:** ۲۰۲۶-۱۲-۲۵ (P02، موج ۳)
- **دامنه:** رکورد واحد تصمیم P02 برای دروازه‌های UIX و نسخه‌های پین‌شدهٔ کتابخانه‌ها؛ مکمل رکورد PRF (WBS-005014) و ADR-0007 (دروازه‌های GEO و رکورد تعویض WBS-008011).
- **محیط اجرا:** sandbox — ۲ هسته / ۴GB / رندر مرورگر با SwiftShader نرم‌افزاری (Playwright 1.57، Chromium headless، 1280×800، DPR 1). طبق PRF#gates سنجه‌های وابسته به GPU رأی نهایی کلاس هدف (Iris Xe) را جایگزین نمی‌کنند؛ اعداد زیر با برچسب صریح ثبت شده‌اند. رشتهٔ کامل محیط در هر artifact آمده است.

## ۱) پنج دروازهٔ UIX (WBS-038030/031/033/034/035) — pass/fail با عدد

| # | وظیفه | دروازه | عدد اندازه‌گیری‌شده (میانه) | آستانه | رأی sandbox | رأی نهایی کلاس هدف |
|---|---|---|---|---|---|---|
| ۱ | WBS-038030 | پوستهٔ React/Zustand + Worker: اعمال دلتای ۲۰۰ رکورد | ۱٫۲ms (p95 ۴٫۹ms؛ ۱٬۰۰۰ به‌روزرسانی lock-step با کامیت sync)؛ نخستین snapshot: ۱۲٫۴ms | ≤ ۸ms (proposed) | **PASS** (سنجهٔ CPU؛ انتقال‌پذیر) + ۰ خطای رندرر در soak ۱۰ دقیقه‌ای، حافظهٔ max ۹٫۵MB | لازم نیست (CPU-بنیان) |
| ۲ | WBS-038031 | FPS زوم جهان MapLibre (۴٬۰۰۰ چندضلعی + ۲٬۰۰۰ نماد، میانهٔ ۶۰s) | **هارنس اختصاصی با پارامتر دقیق پذیرش: ۰٫۹۴ FPS** (میانهٔ ۳×۶۰s؛ اجراهای ۰٫۹۴/۰٫۹۰/۰٫۹۸؛ bench.json) — اجرای قبلی با ۴٬۵۰۰ چندضلعی: ۰٫۸۲ FPS | ≥ ۶۰ FPS | FAIL (محیط نرم‌افزاری؛ هزینهٔ ثابت ~۴۱ms/frame حتی در صحنهٔ سبک — گلوگاه draw-call) | **در صف اجرای ماشین مرجع** — هارنس اختصاصی آماده: `npm run gates:maplibre-uix` (بازنویسی bench.json) |
| ۳ | WBS-038033 | رندر جایگزین PixiJS روی همان بار نقشه | ۶۰٫۰ FPS (سقف vsync؛ ۳×۶۰s پایدار؛ نماد ایستا هم ۶۰٫۰؛ به‌روزرسانی ۲٬۰۰۰ اسپرایت ۰٫۲ms/frame) | ≥ ۶۰ FPS یا ثبت کسری با عدد | **PASS در sandbox** (سیگنال قوی؛ مش ۷۳٬۵۳۲ مثلث تک-draw-call) + جدول مقایسهٔ هم‌واحد با MapLibre ثبت شد | **در صف ماشین مرجع** — `npm run gates:pixijs` |
| ۴ | WBS-038034 | رندر lightweight-charts — ۵۰ بازار × ۱٬۰۴۰ کندل هفتگی (۲۰ سال) | ۱٬۰۶۶ms مجموع (۵۰ نما، OHLC + حجم)؛ انتساب TradingView مرئی در ۵۰/۵۰ نما | ≤ ۵۰۰ms (proposed) | FAIL (۱٬۰۶۶ms) — انتساب PASS | بازبینی: رندر تنبل/مجازی‌سازی (فقط نماهای مرئی) یا اجرای مرجع؛ بودجه (proposed) است |
| ۵ | WBS-038035 | رندر uPlot — ۲۰۰ سری × ۲٬۰۰۰ نقطه + hover | رندر ۵٫۳ms؛ پاسخ hover p95 ۰٫۴ms (۲۰۰ hover) | ≤ ۲۰۰ms؛ hover ≤ ۱۶ms (proposed) | **PASS** (۳۸× و ۴۰× زیر بودجه) | لازم نیست (CPU-بنیان) |

**سنجه‌های تکمیلی ثبت‌شده در همان اجرا:** رنگ‌آمیزی ۴٬۵۰۰ استان — MapLibre ۰٫۶ms / PixiJS ۰٫۳ms (هر دو ≤ ۱۶ms)؛ حافظهٔ ۱۰ دقیقه‌ای — MapLibre ۴۵٫۲MB / PixiJS ۱۹٫۶MB (هر دو ≤ ۵۱۲MB، بدون نشت)؛ زوم شهر — MapLibre ۳٫۲ / PixiJS ۶۰٫۰ FPS؛ stub نمادها (WBS-005011) — ۲۲٫۳ FPS با ایزوله‌سازی کامل هزینه (نمادها به‌تنهایی ~۵٫۵ms/frame؛ بار غالب از draw-callهای پس‌زمینهٔ stub در رندر نرم‌افزاری است).

**هارنس اختصاصی WBS-038032 (اجرا ۲۰۲۶-۱۲-۲۵، recolour.json):** ۱۰۰ اجرای رنگ‌آمیزی ۴٬۵۰۰ استان با پارامتر دقیق پذیرش + هیستوگرام: **p95 = ۱٫۰ms (≤ ۱۶ms — PASS pre-reference)**، میانه ۰٫۶ms، بیشینه ۲۶٫۵ms (۱ پرت‌گردی؛ ۹۲ اجرا در سطل ۰٫۵–۱ms، ۷ اجرا در ۱–۱٫۵ms)؛ ایزوله‌سازی فریم: فریم رنگ‌آمیزی ۱۶٫۷ms برابر فریم بیکار؛ مسیر CPU-بنیان است (setFeatureState) و سیگنال قوی انتقال‌پذیری دارد؛ رأی نهایی طبق متن پذیرش نیازمند اجرای کلاس مرجع.

## ۲) موتور رندر انتخاب‌شده

**پیش‌فرض: MapLibre GL JS 6.22.0 با جایگزین PixiJS 8.23.0 پشت رابط RenderMap** — مطابق ADR-0007؛ فعال‌سازی تعویض فقط با ۳ معیار عددی ثابت رکورد WBS-008011 و فقط از اجرای کلاس هدف. سیگنال نسبی sandbox (PixiJS در سقف vsync در هر سه دروازهٔ FPS؛ MapLibre شکست محیطی) در وزن‌دهی تصمیم مرجع ثبت شد.

## ۳) نسخه‌های پین‌شده (همه ≥ ۲ هفته قدمت در تاریخ پین ۲۰۲۶-۱۲-۲۵)

| کتابخانه | نسخه پین‌شده | تاریخ انتشار npm | سن (روز) | مجوز | نقش |
|---|---|---|---|---|---|
| react | 19.2.9 | 2026-10-14 | 72 | MIT | پوستهٔ UI |
| zustand | 5.1.0 | 2026-11-06 | 49 | MIT | مدیریت حالت پوسته |
| maplibre-gl | 6.22.0 | 2026-12-10 | 15 | BSD-2-Clause | موتور نقشهٔ پیش‌فرض |
| pixi.js | 8.23.0 | 2026-11-11 | 44 | MIT | موتور نقشهٔ جایگزین |
| lightweight-charts | 5.4.0 | 2026-12-09 | 16 | Apache-2.0 | نمودار OHLC بازار (انتساب TradingView الزامی — AUTO-055؛ در اسپایک ۵۰/۵۰ مرئی) |
| uplot | 1.6.32 | 2025-03-14 | 651 | MIT | سری‌های زمانی |
| earcut | 3.2.4 | 2026-09-28 | 88 | MIT | مثلث‌بندی چندضلعی (اسپایک رندر) |

همه در `package.json` ریشهٔ مخزن پین شده‌اند (بدون `^`/`~`)؛ `package-lock.json` قفل کامل وابستگی‌ها را ثبت می‌کند. ابزار اجرا (نه بخشی از تصمیم): Playwright 1.57.0 (سراسری)، esbuild (باندل اسپایک پوسته).

## ۴) شواهد

- `packages/render-map/spikes/maplibre/artifacts/world-gates.json` (WBS-008009/038031/038032)
- `packages/render-map/spikes/maplibre/artifacts/bench.json` + `recolour.json` — هارنس اختصاصی WBS-038031/038032 با پارامترهای دقیق پذیرش (۴٬۰۰۰ چندضلعی + ۲٬۰۰۰ نماد / ۱۰۰ اجرای رنگ‌آمیزی با هیستوگرام)
- `packages/render-map/spikes/pixijs/artifacts/world-gates.json` + `comparison-maplibre-pixijs.json` (WBS-008045/038033)
- `packages/render-map/spikes/city-zoom/artifacts/city-gates.json` (WBS-008046)
- `packages/tools/perf/spikes/map-symbols/artifacts/symbols-bench.json` + `symbols-isolation.json` (WBS-005011)
- `packages/ui/spikes/charts/artifacts/uplot-bench.json` + `lightweight-charts.json` (WBS-038034/035)
- `packages/ui/spikes/shell/artifacts/shell-spike.json` (WBS-038030)
- رکوردها: ADR-0007 § رکورد تصمیم تعویض (WBS-008011)؛ PRF#p02-feasibility-record (WBS-005014)؛ ADR-0012 جدول بودجه‌ها

## ۵) تکلیف باقی‌مانده

اجرای چهار دروازهٔ GPU-وابسته (UIX.031، UIX.033 روی هر دو موتور، UIX.032-p95-مرجع، GEO دروازه‌های ۱/۲/۵) روی ماشین کلاس هدف (Iris Xe): روی لپ‌تاپ کاربر `npm install && npm run gates:all` در ریشهٔ مخزن؛ هر اسپایک artifact خود را بازنویسی می‌کند و رأی نهایی در ADR-0007/0012 و این رکورد با CHG ثبت می‌شود. `gates:all` اکنون همهٔ گیت‌ها را حتی با رأی FAIL اجرا می‌کند (رفع زنجیرهٔ `&&`) و گیت اختصاصی `maplibre-uix` (WBS-038031/038032 با پارامترهای دقیق پذیرش) را هم پوشش می‌دهد؛ لاگ کامل در `packages/tools/perf/artifacts/gate-suite.log`.
