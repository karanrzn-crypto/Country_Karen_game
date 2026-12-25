# ADR-0002 — چیدمان monorepo و مرزهای بسته‌ها

- **شناسه:** ADR-0002 (خروجی WBS-001026)
- **وضعیت:** PROPOSED — در انتظار دروازهٔ بازبینی معماری (WBS-001040)
- **تاریخ:** 2026-12-25
- **مالک:** FND (معمار)
- **مراجع:** AUTO-048 (Worker-محور)، AUTO-053 (رندرکنندهٔ جایگزین پشت رابط انتزاعی)، DEF-001 (BattleOutcome)، FND#architecture-map

## زمینه

پروژه یک monorepo با pnpm workspace است؛ باید مرزها طوری بریده شوند که (۱) هستهٔ شبیه‌سازی از رندر و UI جدا بماند (قاعدهٔ ۲ سازگاری سه‌بعدی FND و ADR-0007)، (۲) قراردادهای داده‌ای نسخه‌دار نقطهٔ تماس تنها باشند، (۳) harness کارایی بتواند هر بسته را جدا بنچمارک کند.

## تصمید

**۶ بسته + ۱ اپ با ماتریس جهت مجاز واحد و صفر چرخه:**

| بسته | نقش | مالک واحد |
|---|---|---|
| `apps/desktop` | پوستهٔ Electron: main process، میزبان رندرر، ساخت Worker شبیه‌سازی، منوی بومی، دروازهٔ فایل ذخیره | UIX |
| `packages/contracts` | قراردادهای نسخه‌دار: پوشهٔ پیام Worker، BattleOutcome (DEF-001)، schema های chunk ذخیره، انواع view-model | FND |
| `packages/sim-core` | موتور شبیه‌سازی: زمان‌بند DAG (AUTO-052)، مخازن SoA، سیستم‌های دامنه، PRNG و هش قطعی | KRN |
| `packages/render-map` | رابط `RenderMap` + پیاده‌سازی MapLibre + جایگزین PixiJS (AUTO-053) + تبدیل CRS نمایش (GEO#coordinate-systems) | GEO |
| `packages/ui` | پوستهٔ React/Zustand: پنل‌ها، نمودارها، اتصال فقط‌خواندنی به view-model | UIX |
| `packages/data-scenario` | خط لولهٔ دادهٔ سناریو: رجیستر منبع (AUTO-044)، اعتبارسنجی توپولوژی، بستهٔ دادهٔ بارگذاری | SCN |
| `packages/tools/perf` | harness بنچمارک (PRF#harness-spike) و اسپایک‌های P02 | PRF |

## ماتریس جهت مجاز (ستون → سطر یعنی «مجاز به وابستگی»)

| از ↓ به → | contracts | sim-core | render-map | ui | data-scenario | tools/perf | apps/desktop |
|---|---|---|---|---|---|---|---|
| contracts | — | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| sim-core | ✓ | — | ✗ | ✗ | ✗ | ✗ | ✗ |
| render-map | ✓ | ✗ | — | ✗ | ✗ | ✗ | ✗ |
| ui | ✓ | ✗ | ✓ (فقط رابط) | — | ✗ | ✗ | ✗ |
| data-scenario | ✓ | ✗ | ✗ | ✗ | — | ✗ | ✗ |
| tools/perf | ✓ | ✓ | ✓ | ✓ | ✗ | — | ✗ |
| apps/desktop | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |

**قواعد ماتریس (صفر چرخه):**
1. `contracts` پایهٔ برگ است؛ به هیچ بسته‌ای وابسته نیست — هر چرخه‌ای ناگزیر از آن می‌گذرد، پس چرخه ممکن نیست.
2. `sim-core` به هیچ بستهٔ نمایش/رابط وابسته نمی‌شود؛ تنها مسیر خروجی آن پیام‌های `contracts` است (AUTO-048).
3. `ui` فقط از طریق رابط `render-map` و فقط از طریق پیام‌های `contracts` با `sim-core` حرف می‌زند؛ وابستگی مستقیم ممنوع.
4. هیچ بسته‌ای به `apps/desktop` وابسته نمی‌شود (اپ برگ مصرف‌کننده است).
5. `tools/perf` فقط میزبان آزمون است و در بستهٔ محصول توزیع نمی‌شود (devDependency سطح ریشه).
6. جهت‌های مجاز با قاعدهٔ لینت `import/no-restricted-paths` (zone) در ESLint به‌صورت خودکار اعمال می‌شود (شناسهٔ آزمون: MONO-001).

## پیامدها

- مثبت: تعویض رندرکننده (ADR-0007) فقط `render-map` را لمس می‌کند؛ مهاجرت به Rust/WASM (ASM-013) فقط داخل `sim-core` ممکن می‌شود.
- منفی: مقدار تشریفات اولیه (۷ پکیج‌منیج) — با قالب workspace pnpm یک‌باره حل می‌شود.
- `data/scenario` دادهٔ بزرگ را در مخزن نگه نمی‌دارد؛ خروجی خط لوله در پوشهٔ artifact نسخه‌دار خارج از git قرار می‌گیرد (ملاحظهٔ FND#data-pipeline).

## الزام‌های اعتبارسنجی

- [TC] MONO-001: آزمون ESLint zone ها — هر import خارج از ماتریس = شکست build.
- [TC] MONO-002: `pnpm ls --strict-peer-dependencies` بدون خطا در CI.
