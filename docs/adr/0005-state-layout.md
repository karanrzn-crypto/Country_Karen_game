# ADR-0005 — قواعد حالت معتبر و چیدمان حالت

- **شناسه:** ADR-0005 (خروجی WBS-001029)
- **وضعیت:** PROPOSED — در انتظار دروازهٔ بازبینی معماری (WBS-001040)
- **تاریخ:** 2026-12-25
- **مالک:** KRN
- **مراجع:** FND#truth-vs-ui، AUTO-052 (زمان‌بند DAG و کش)، ADR-0003، اسپایک SoA (WBS-002050)

## تصمیم

**جدول مالکیت — هر کد دامنه صاحب یگانهٔ دادهٔ معتبر خود است (۱ مالک به‌ازای داده؛ صفر دادهٔ دومالک):**

| کد دامنه | بستهٔ میزبان حالت معتبر | کد دامنه | بستهٔ میزبان حالت معتبر |
|---|---|---|---|
| AGR | sim-core | MIL | sim-core |
| AIC | sim-core | MKT | sim-core |
| ART | (بدون حالت — دارایی) | ORG | sim-core |
| BAL | sim-core (ضرایب) | POL | sim-core |
| CLM | sim-core | POP | sim-core |
| CTY | sim-core | POP/HHD | sim-core |
| DIP | sim-core | PRF | packages/tools/perf (خط پایه) |
| ECO | sim-core | REL | apps/desktop (متادیتای بسته) |
| ELE | sim-core | RES | sim-core |
| EVT | sim-core (آرشیو append-only) | SAV | sim-core (سریال‌ساز) |
| FIN | sim-core | SCN | data-scenario (دادهٔ سناریو) |
| FND | sim-core (رجیسترها) | TEC | sim-core |
| GAM | sim-core | TER | sim-core |
| GEO | sim-core (هندسه + CRS ذخیره) | TIM | sim-core (ساعت) |
| GOV | sim-core | TRD | sim-core |
| HHD | sim-core | TST | (بدون حالت — آزمون) |
| IND | sim-core | UIX | packages/ui (فقط view-model؛ دادهٔ نمایشی بازتولیدپذیر) |
| INF | sim-core | URB | sim-core |
| INT | sim-core | WAR | sim-core (و BattleOutcome قرارداد) |
| KNW | sim-core | KRN | sim-core (زیرساخت) |
| LOG | sim-core | | |

عرض حالت هر دامنه به‌صورت SoA (ستون‌های Float64Array) در مخازن `sim-core` است؛ دامنهٔ مالک، تنها نویسندهٔ ستون‌های خود است و خواندنِ دامنه‌های دیگر فقط از طریق قراردادهای `contracts` (پیام/تابع خواندنی نسخه‌دار).

**قاعدهٔ چیدمان (id و نمایه):** شناسهٔ موجودیت‌ها عدد صحیح پایدار (uint32) است؛ نمایهٔ آرایه‌های SoA همان شناسهٔ موجودیت است (id = index)؛ بازتخصیص id ممنوع — موجودیت حذف‌شده در freelist می‌رود و id دوباره استفاده نمی‌شود تا بازپخش و ذخیره قطعی بماند. ترتیب کانونی پیمایش همیشه صعودی بر اساس id است (ADR-0004 DET-R2).

**منبع نماها:** هر دادهٔ نمایشی UI از view-model پیام‌ها می‌آید (ADR-0003)؛ UI هیچ داده‌ای را «حدس» نمی‌زند (FND#truth-vs-ui).

## گزینهٔ ردشده

حالت مالکِ UI (الگوی Flux کلاسیک با ردوایز از سمت UI): سرچشمهٔ دوم برای داده ایجاد می‌کند، بازپخش قطعی را غیرممکن می‌کند و با ستون اطمینان داده (لایهٔ اطمینان AUTO-044) ناسازگار است. رد.

## الزام‌های اعتبارسنجی

- [TC] ST-001: اسکن مخازن — هر ستون SoA دقیقاً یک دامنهٔ نویسندهٔ اعلام‌شده دارد (read/write sets زمان‌بند، AUTO-052).
- [TC] ST-002: هیچ id بازتخصیص‌شده‌ای در ۱۰٬۰۰۰ تیک (آزمون بازپخش).
