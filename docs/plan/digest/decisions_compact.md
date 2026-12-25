**DEC-001** [USER (explicit)] هویت بازی
   EN: Single-player 2D grand-strategy living-world simulation; no multiplayer.
   FA: بازی تک‌نفره‌ی دوبعدی استراتژی کلان و شبیه‌سازی جهان زنده؛ بدون چندنفره.
   Systems: GAM | Changeability: —

**DEC-002** [USER (explicit)] نقش بازیکن و جهان مستقل
   EN: Player controls one country; all others autonomous AI; world evolves without the player.
   FA: بازیکن یک کشور را کنترل می‌کند؛ همه‌ی کشورهای دیگر با AI مستقل؛ جهان بدون دخالت بازیکن ادامه می‌یابد.
   Systems: GAM, AIC | Changeability: —

**DEC-003** [USER (explicit)] پیروزی و شکست
   EN: Clear victory/defeat; not an endless sandbox by default; final defeat ends the game.
   FA: شرایط روشن پیروزی و شکست؛ حالت پیش‌فرض سندباکس بی‌پایان نیست؛ شکست نهایی بازی را تمام می‌کند (بدون تبعید/مقاومت).
   Systems: GAM | Changeability: —

**DEC-004** [USER (explicit)] سطح واقع‌گرایی
   EN: Balanced realism: meaningful cause/effect, no irrelevant detail.
   FA: واقع‌گرایی متعادل: علت و معلول معنادار و عمق قابل‌توجه، بدون جزئیات بی‌فایده.
   Systems: INT | Changeability: —

**DEC-005** [USER (explicit)] زمان پیوسته
   EN: Continuous time with pause/resume/speed; systems update at different frequencies; elections on dates.
   FA: زمان پیوسته با توقف، ازسرگیری و سرعت متغیر؛ سیستم‌ها با نرخ‌های به‌روزرسانی متفاوت؛ انتخابات در تاریخ‌های مشخص.
   Systems: TIM | Changeability: —

**DEC-006** [USER (explicit)] سناریوهای تاریخی
   EN: Multiple start scenarios; history fully open after start; no compulsory events.
   FA: چند سال/سناریوی آغازین؛ پس از آغاز تاریخ کاملاً باز و بدون رویداد اجباری.
   Systems: SCN | Changeability: —

**DEC-007** [USER (explicit)] جغرافیای واقعی
   EN: Real Earth geography and real countries per scenario; borders can change later.
   FA: جغرافیا و کشورهای واقعیِ سناریو؛ مرزها بعداً می‌توانند تغییر کنند (تجزیه، اتحاد، استقلال، اشغال).
   Systems: GEO, TER | Changeability: —

**DEC-008** [USER (explicit)] سلسله‌مراتب مکانی
   EN: Country → province → city/area hierarchy; everything is spatially distributed.
   FA: کشور ← استان ← شهر/ناحیه؛ جمعیت، منابع، تولید و زیرساخت توزیع مکانی دارند.
   Systems: CTY, GEO | Changeability: —

**DEC-009** [USER (explicit)] سبک بصری و زوم
   EN: Illustrated realistic 2D map (not pixel art); continuous zoom world→province→city.
   FA: نقشه‌ی دوبعدی مصور و واقع‌نما (نه پیکسل‌آرت)؛ زوم پیوسته از جهان تا شهر با جزئیات شهری منسجم.
   Systems: GEO, URB, ART, UIX | Changeability: —

**DEC-010** [USER (explicit)] انتخاب کشور
   EN: Any available country in the scenario is selectable, including small/weak ones.
   FA: هر کشور قابل‌انتخابِ سناریو (حتی کوچک و ضعیف).
   Systems: GAM, SCN | Changeability: —

**DEC-011** [USER (explicit)] کنترل راهبردی پس از انتخابات
   EN: Player keeps strategic control even if preferred party loses; never switched to the opposition.
   FA: بازیکن حتی با باخت حزب مطلوب، کنترل راهبردی را حفظ می‌کند و به کنترل حزب مخالف منتقل نمی‌شود.
   Systems: ELE, GOV | Changeability: —

**DEC-012** [USER (explicit)] قدرت محدود بازیکن
   EN: Player is not an absolute ruler; institutions can block/delay/amend policies.
   FA: بازیکن فرمانروای مطلق نیست؛ احزاب، مجلس، نهادها و گروه‌های اجتماعی می‌توانند سد، تأخیر یا اصلاح کنند.
   Systems: GOV, POL, ELE | Changeability: —

**DEC-013** [USER (explicit)] مدیریت هیبریدی استان
   EN: Hybrid provincial administration: direct control or delegation to governors with limits.
   FA: مدیریت مستقیم یا واگذاری به استاندار با سقف سیاست و امکان پس‌گیری.
   Systems: INF | Changeability: —

**DEC-014** [USER (explicit)] ساخت پروژه با مکان‌یابی خودکار
   EN: Player picks project type + province; simulation auto-selects site; no manual tile placement.
   FA: بازیکن نوع پروژه و استان را برمی‌گزیند؛ مکان دقیق را شبیه‌سازی خودکار انتخاب می‌کند؛ رشد عادی محله‌ها خودکار؛ بدون چینش دستی ساختمان.
   Systems: INF, URB | Changeability: —

**DEC-015** [USER (explicit)] اقتصاد زنده
   EN: Living economy: real production/consumption/trade altering inventories, budgets, availability, prices.
   FA: اقتصاد زنده: تولید، مصرف و تجارتِ واقعی روی موجودی، بودجه، دسترسی و قیمت اثر می‌گذارد؛ تجارت تزئینی نیست.
   Systems: ECO, MKT, TRD | Changeability: —

**DEC-016** [USER (explicit)] بازار جهانی و داخلی
   EN: Global reference market per resource + domestic markets; OHLC charts; (water/electricity exception: AUTO-015).
   FA: هر منبع قیمت مرجع جهانی و هر کشور بازار داخلی دارد؛ نمودار کندل/OHLC، حجم، تغییر درصدی و بازه‌های زمانی؛ (استثنای آب/برق: AUTO-015).
   Systems: MKT, UIX | Changeability: —

**DEC-017** [USER (explicit)] تجارت دوجانبه
   EN: Player trades via direct bilateral negotiation; markets remain and are affected by deals.
   FA: روش تجارت بازیکن مذاکره‌ی مستقیم دوجانبه است؛ بازارها حذف نمی‌شوند و معاملات روی عرضه، تقاضا، موجودی و قیمت اثر می‌گذارند.
   Systems: TRD, MKT | Changeability: —

**DEC-018** [USER (explicit)] زنجیره‌های تولید
   EN: Production chains raw → intermediate → finished, civilian and military.
   FA: زنجیره‌ی خام ← واسطه ← نهایی، غیرنظامی و نظامی.
   Systems: IND | Changeability: —

**DEC-019** [USER (explicit)] مالیه و ثبات اقتصادی
   EN: Taxation, budgets, debt, inflation, unemployment, cycles, financial stress.
   FA: مالیات، بودجه، بدهی، تورم، بیکاری، چرخه‌های اقتصادی و تنش مالی.
   Systems: ECO, FIN | Changeability: —

**DEC-020** [USER (explicit)] مهار گلوله‌برفی
   EN: Anti-snowball via coherent mechanisms, no artificial rubber-banding.
   FA: جلوگیری از اثر گلوله‌برفی با سازوکارهای منطقی، بدون rubber-banding مصنوعی؛ نه سلطه‌ی دائمی ثروتمند، نه گرفتاری دائمی فقیر، نه هم‌شکلی.
   Systems: ECO, BAL | Changeability: —

**DEC-021** [USER (explicit)] بدون شبیه‌سازی شرکت
   EN: No private-company / corporate-investment simulation.
   FA: شبیه‌سازی شرکت خصوصی/سرمایه‌گذاری شرکتی از محدوده‌ی فعلی حذف است.
   Systems: IND, ECO | Changeability: —

**DEC-022** [USER (explicit)] حکومت‌ها و نهادها
   EN: Different governments/constitutions; parties, elections, parliament, cabinets; votes ≠ seats.
   FA: حکومت‌ها و قانون‌های اساسی متفاوت؛ احزاب، انتخابات، مجلس، ائتلاف و کابینه؛ سهم رأی با سهم کرسی فرق دارد.
   Systems: GOV, ELE | Changeability: —

**DEC-023** [USER (explicit)] ناآرامی و تغییر رژیم
   EN: Regime change is costly/resisted; protests, strikes, coups, revolutions.
   FA: تغییر رژیم/ساختار قانون اساسی پرهزینه و با مقاومت است؛ اعتراض، اعتصاب، کودتا و انقلاب.
   Systems: POL | Changeability: —

**DEC-024** [USER (explicit)] دیپلماسی و اعتبار
   EN: Alliances, treaties, sanctions, war/peace, reparations; relationship memory; credibility.
   FA: اتحاد، خصومت، معاهده، تحریم، جنگ، صلح و غرامت؛ حافظه‌ی روابط؛ اعتبار بین‌المللی.
   Systems: DIP | Changeability: —

**DEC-025** [USER (explicit)] سازمان‌های بین‌المللی
   EN: UN-like organization plus regional/international organizations.
   FA: سازمان جهانی شبیه سازمان ملل و سازمان‌های منطقه‌ای/بین‌المللی (اختیارات دقیق در طراحی).
   Systems: ORG | Changeability: —

**DEC-026** [USER (explicit)] گلوگاه‌ها
   EN: Waterways/straits/canals/ports/routes have real economic and geopolitical effects.
   FA: آبراه‌ها، تنگه‌ها، کانال‌ها، بنادر و مسیرهای تجاری اثر اقتصادی و ژئوپلیتیک واقعی دارند.
   Systems: LOG | Changeability: —

**DEC-027** [USER (explicit)] ارتش دوبعدی
   EN: Land/naval/air forces with manpower, equipment, training, commanders, morale, supply, maintenance.
   FA: نیروی زمینی، دریایی و هوایی با سربازگیری، تجهیزات، فناوری، آموزش، فرمانده، روحیه، تدارکات، نگهداری، عملیات، اشغال و صلح.
   Systems: MIL, WAR | Changeability: —

**DEC-028** [USER (explicit)] فرمان‌دهی روی نقشه
   EN: Armies visible on map with orders; details in menus; battles simulated.
   FA: ارتش‌ها روی نقشه دیده می‌شوند؛ بازیکن دستور حرکت/حمله/دفاع/عقب‌نشینی می‌دهد؛ جزئیات در منوها؛ نبردها شبیه‌سازی می‌شوند.
   Systems: WAR, UIX | Changeability: —

**DEC-029** [USER (explicit)] تعویق نبرد سه‌بعدی
   EN: Playable 3D battles deferred; only keep ability to exchange validated battle outcomes.
   FA: میدان نبرد سه‌بعدی قابل‌بازی تا تکمیل و آزمون بازی دوبعدی معوق است؛ فقط اصل تبادل نتیجه‌ی معتبر حفظ می‌شود.
   Systems: WAR | Changeability: —

**DEC-030** [USER (explicit)] همه‌ی کشورها فعال
   EN: All countries truly active; optimize instead of freezing/faking distant countries.
   FA: همه‌ی کشورها واقعاً فعال و شبیه‌سازی‌شده‌اند؛ بدون منجمد/جعلی کردن کشورهای دور؛ بهینه‌سازی به‌جای حذف.
   Systems: AIC, PRF | Changeability: —

**DEC-031** [USER (explicit)] بحران‌های علّی و رویداد
   EN: Causal crisis chains; notifications + comprehensive archive; AI with long-term goals and memory.
   FA: بحران‌های زنجیره‌ای علّی؛ اعلان‌های مهم + آرشیو جامع؛ AI با اهداف بلندمدت، حافظه و واکنش به رویدادها.
   Systems: EVT, AIC | Changeability: —

**DEC-032** [USER (explicit)] جمعیت
   EN: Fertility, mortality, aging, employment, migration, refugees, social groups; aggregate not individual.
   FA: زاد و ولد، مرگ‌ومیر، پیری، اشتغال، مهاجرت، پناهندگی و گروه‌های اجتماعی؛ جمعیت تجمیعی است نه فرد به فرد.
   Systems: POP | Changeability: —

**DEC-033** [USER (explicit)] اقلیم و منابع حیاتی
   EN: Climate, seasons, floods, droughts; water and energy with production/distribution limits.
   FA: اقلیم، فصل‌ها، سیل، خشکسالی و اثرات محیطی؛ آب و انرژی با محدودیت تولید و توزیع.
   Systems: CLM, RES | Changeability: —

**DEC-034** [USER (explicit)] زیرساخت و لجستیک
   EN: Roads, rail, airports, ports, hospitals, schools, utilities, storage, transport capacity.
   FA: جاده، راه‌آهن، فرودگاه، بندر، بیمارستان، مدرسه، شبکه‌های خدماتی، انبار و ظرفیت حمل.
   Systems: INF, LOG | Changeability: —

**DEC-035** [USER (explicit)] فناوری
   EN: Technology and research across industrial, agricultural, military, medical, educational, transport.
   FA: فناوری و پژوهش در حوزه‌های صنعتی، کشاورزی، نظامی، پزشکی، آموزشی و حمل‌ونقل.
   Systems: TEC | Changeability: —

**DEC-036** [USER (explicit)] آمار و تحلیل
   EN: Global statistics, country comparison, history timeline, price charts, analytical views.
   FA: آمار جهانی، مقایسه‌ی کشورها، خط زمانی تاریخ، نمودار قیمت و شاخص‌های تحلیلی.
   Systems: UIX, EVT | Changeability: —

**DEC-037** [USER (explicit)] مرز فاز طراحی
   EN: Design-only phase: no code, scaffolding or installs until the user explicitly approves.
   FA: تا اجازه‌ی صریح کاربر: هیچ کد، پروژه، فایل پیاده‌سازی، نمونه‌ی اولیه یا نصب بسته انجام نمی‌شود.
   Systems: FND | Changeability: —

**AUTO-001** [CLAUDE (autonomous)] منبع حقیقت دفترها و نقشه‌راه
   EN: The roadmap workbook is the single source of truth for WBS/decisions/risks; after approval its IDs are mirrored in repo docs/adr.
   FA: فایل Excel نقشه‌راه منبع حقیقت است؛ پس از مجوز پیاده‌سازی همین شناسه‌ها (WBS/DEC/AUTO/RISK) در اسناد docs/ مخزن (ADR و spec) بازتاب می‌یابند.
   Systems: FND, INT | Changeability: آسان

**AUTO-002** [CLAUDE (autonomous)] ترتیب فازها (۳۳ فاز مبتنی بر وابستگی)
   EN: 33 phases ordered by true dependencies; phase and milestone are separate axes; a task's prerequisites must have phase and milestone <= its own.
   FA: ۳۳ فاز بر پایه‌ی وابستگی (P01..P33). فاز = لایه‌ی وابستگی ساخت؛ نقطه‌ی عطف = وضعیت یکپارچه‌ی قابل‌آزمون؛ این دو محور جدا و هر وظیفه هر دو را دارد. قاعده: پیش‌نیاز هر وظیفه در فاز و نقطه‌ی عطف برابر یا زودتر است.
   Systems: FND, INT | Changeability: متوسط (تا پیش از شروع پیاده‌سازی آسان)

**AUTO-003** [CLAUDE (autonomous)] طرح شناسه، سلسله‌مراتب و اندازه‌ی وظایف
   EN: Task IDs: stable WBS-NNNNNN plus hierarchical code DOM-EPnn-FEnn-TKnnn; sizes XS/S/M/L only (no XL).
   FA: شناسه‌ی اصلی WBS-NNNNNN (یکتا و تغییرناپذیر) + کد سلسله‌مراتبی DOM-EPnn-FEnn-TKnnn برای ناوبری. اندازه‌ها XS/S/M/L (حداکثر L ≈ ۱ تا ۳ روز کاری با کمک AI)؛ XL مجاز نیست و باید شکسته شود.
   Systems: FND | Changeability: دشوار پس از شروع اجرا

**AUTO-004** [CLAUDE (autonomous)] وضعیت‌ها، تیک و شمارش سخت‌گیرانه‌ی پیشرفت
   EN: Five statuses exactly as the user specified; progress counts only status=COMPLETED & VERIFIED AND tick=checked AND evidence present; high/critical risk needs independent review.
   FA: ۵ وضعیت دستور شما عیناً (NOT STARTED/IN PROGRESS/COMPLETED & VERIFIED/BLOCKED/REWORK REQUIRED). پیشرفت واقعی فقط وظایفی را می‌شمارد که هم‌زمان وضعیت COMPLETED & VERIFIED، تیک ☑ و شاهد غیرخالی داشته باشند. وظایف با ریسک بالا/بحرانی نیازمند بازبینی مستقل‌اند (ستون جدا).
   Systems: FND, TST | Changeability: آسان

**AUTO-005** [CLAUDE (autonomous)] مدل نقاط عطف M00..M14
   EN: Milestones M00..M14 with entry/exit criteria; M07 = minimum playable simulation; M08 = system-complete 2D build.
   FA: ۱۵ نقطه‌ی عطف M00..M14 (طراحی ← معماری ← پایه‌ی مهندسی ← نمونه‌ی اولیه ← آلفاها ← MPS ← کامل‌سیستمی ← یکپارچه ← توازن ← داده ← کارایی ← RC ← انتشار) هر کدام با ورودی/خروجی/دروازه‌ی کیفیت/شواهد/برگشت.
   Systems: FND, INT | Changeability: متوسط

**AUTO-006** [CLAUDE (autonomous)] وظایف سخت‌سازی، رفع خطا و رگرسیون (قالبی)
   EN: Each system domain gets 4 template hardening tasks in P32 (defect burn-down, regression tests per fixed bug, re-verification after final integration, doc freeze).
   FA: برای هر دامنه‌ی سیستمی ۴ وظیفه‌ی قالبی در فاز P32: (۱) پاکسازی نقص‌های بحرانی/عمده (۲) آزمون رگرسیون برای هر باگ بسته‌شده (۳) بازتأیید پس از ادغام نهایی (۴) انجماد مستندات. معیارها بر پایه‌ی شمارش نقص در ردیاب است.
   Systems: INT, TST | Changeability: آسان

**AUTO-007** [CLAUDE (autonomous)] تعداد وظایف حاصل تجزیه است، نه سهمیه
   EN: No task-count quota: decompose each requirement until each leaf has one verifiable outcome and size <= L.
   FA: هیچ سهمیه‌ای تعیین نشد. قاعده‌ی توقف: هر وظیفه یک خروجی قابل‌تأیید دارد و ≤ L است؛ تعداد نهایی در گزارش ممیزی با دلیل توضیح داده می‌شود.
   Systems: FND, INT | Changeability: آسان

**AUTO-008** [CLAUDE (autonomous)] قابلیت‌های اختیاری و تأییدنشده خارج از پایه‌ی محدوده
   EN: Optional/unapproved features (covert ops, sabotage, tech theft, soft power, black market, piracy, brain drain, post-victory sandbox, modding, extra languages) are excluded from baseline scope.
   FA: همه‌ی این موارد خارج از پایه‌ی محدوده و در دفتر «اختیاری/معوق» ثبت شدند (OPT-xxx)؛ هیچ وظیفه‌ی اجرایی ندارند مگر نقطه‌ی توسعه‌ی ارزان (hook) که صریحاً برچسب خورده باشد. بازبینی با تأیید صریح شما.
   Systems: INT, KNW, DIP, LOG | Changeability: آسان (با تأیید کاربر)

**AUTO-009** [CLAUDE (autonomous)] تعویق نبرد سه‌بعدی و تنها نقطه‌ی اتصال آینده
   EN: 3D battles deferred (DEF-001); only a validated BattleOutcome record is shared between the 2D resolver and any future battle source.
   FA: فقط یک قرارداد داده‌ای: BattleOutcome (تلفات، تجهیزات، تغییر کنترل، روحیه) که حل‌کننده‌ی نبرد ۲D نیز با همان تولید/مصرف می‌کند و اعتبارسنج دارد. هیچ طراحی دوربین/کنترل/دارایی ۳D انجام نمی‌شود. بقیه در شیت DEFERRED_OPTIONAL (DEF-001).
   Systems: WAR | Changeability: آسان

**AUTO-010** [CLAUDE (autonomous)] مدل نقطه‌ی شروع تاریخی و فهرست سناریوها
   EN: Curated scenarios with an extensible pipeline; v1.0 ships S1960, S1990, S2025 (reference scenario first = S2025); earlier eras are post-1.0 content.
   FA: سناریوهای منتخب با پایپ‌لاین قابل‌گسترش. نسخه‌ی ۱٫۰: S1960 (۱ ژانویه‌ی ۱۹۶۰)، S1990، S2025 (۱ ژانویه‌ی ۲۰۲۵؛ سال داده‌ی پایه ۲۰۲۴ با برآوردهای برچسب‌خورده). سناریوی مرجع اول S2025 است؛ ۱۹۴۵ و پیش از آن مشمول افزونه‌ی پس از ۱٫۰ (شاخه‌ی داده، نه تغییر هسته).
   Systems: SCN, GAM | Changeability: متوسط

**AUTO-011** [CLAUDE (autonomous)] قواعد انتخاب‌پذیری کشور
   EN: Selectable = sovereign states + de-facto states with effective government, territorial control and armed forces (flag 'contested'); dependencies/colonies start as provinces of their administrator.
   FA: انتخاب‌پذیر: دولت‌های مستقل سناریو + موجودیت‌های de-facto که دولت مؤثر، کنترل ارضی و نیروی مسلح دارند (برچسب «مورد مناقشه»). قلمروهای وابسته/مستعمره در شروع بخشی از استان‌های دولت اداره‌کننده‌اند و انتخاب‌پذیر نیستند؛ استقلال آن‌ها از مسیر شبیه‌سازی (TER) پدید می‌آید. دولت در تبعید مدل نمی‌شود.
   Systems: SCN, GAM, TER | Changeability: آسان

**AUTO-012** [CLAUDE (autonomous)] چارچوب پیروزی و شکست
   EN: Victory = chosen objective family satisfied and held for a hold period; terminal defeat only via a state-continuity test; no single power score; scenario horizon gives a final tiered evaluation.
   FA: خانواده‌های هدف: بقا/حاکمیت، توسعه‌ی ملی، نفوذ منطقه‌ای، جایگاه قدرت بزرگ، آرمان ارضی، هدف قانون‌اساسی/ایدئولوژیک، و اهداف ویژه‌ی سناریو. بازیکن در آغاز یک یا چند هدف شدنی برای کشورش را برمی‌گزیند؛ پیروزی = تحقق هدف و نگهداشت آن به‌اندازه‌ی «دوره‌ی نگهداشت» (پارامتر). افق سناریو ارزیابی پایانی با ردیف نتیجه دارد. شکست نهایی = از دست رفتن تداوم دولت طبق «آزمون تداوم» (الحاق، انحلال رسمی، تسلیم با از بین رفتن دولت، فروپاشی به جانشینان بدون تداوم)؛ سقوط دولت/پایتخت یا اشغال جزئی پایان بازی نیست. هیچ امتیاز واحد «قدرت» وجود ندارد.
   Systems: GAM, BAL, UIX | Changeability: متوسط

**AUTO-013** [CLAUDE (autonomous)] خط لوله‌ی اقتدار بازیکن
   EN: Every player/AI command goes through the same Command Bus: institutional gate (approve/delay/amend/block with reasons) then implementation scaled by state capacity.
   FA: هر فرمان: ثبت ← «دروازه‌ی نهادی» (قانون اساسی، مجلس، احزاب، دادگاه، مناطق ← نتیجه: تأیید/تأخیر/اصلاح/مسدود با دلیل) ← «اجرا» (ظرفیت دولت، بودجه، تبعیت اداری ← ضریب اثربخشی) ← پیامدهای اجتماعی. بازیکن و AI از یک گذرگاه فرمان (Command Bus) استفاده می‌کنند.
   Systems: GOV, POL, ELE, KRN | Changeability: دشوار پس از پیاده‌سازی

**AUTO-014** [CLAUDE (autonomous)] کاتالوگ اولیه‌ی منابع و کالاها
   EN: Baseline catalog of 31 goods: 14 raw (grain, other crops, livestock, fish, timber, iron ore, coal, crude oil, natural gas, non-ferrous ore, gold/precious, stone/aggregates, rare/critical minerals, fresh water) + 17 processed incl. electricity and 4 military categories.
   FA: پایه‌ی ۳۱ کالا. خام: غلات، محصولات زراعی/باغی دیگر، فرآورده‌های دامی، ماهی، چوب، سنگ‌آهن، زغال‌سنگ، نفت خام، گاز طبیعی، سنگ‌معدن غیرآهنی، طلا و فلزات گرانبها، سنگ و مصالح، کانی‌های نادر/راهبردی، آب شیرین. فرآوری‌شده: فولاد، فلزات غیرآهنی تصفیه‌شده، سوخت پالایش‌شده، مواد شیمیایی و کود، الوار و کاغذ، غذای فرآوری‌شده، مصالح ساختمانی، برق، ماشین‌آلات و کالای سرمایه‌ای، الکترونیک و قطعات پیشرفته، کالای مصرفی، دارو و تجهیزات پزشکی، مهمات و سلاح سبک، تجهیزات زرهی و توپخانه، شناورها و سامانه‌های دریایی، هواپیما و پدافند هوایی، قطعات یدکی و نگهداری. فهرست توسعه‌ی بعدی در طراحی RES/IND.
   Systems: RES, IND, MKT, TRD | Changeability: متوسط

**AUTO-015** [CLAUDE (autonomous)] آب و برق بازار جهانی ندارند
   EN: Water and electricity have no global reference market: domestic market (grid for power) plus treaty/interconnector-based cross-border exchange; other 29 goods have global reference markets.
   FA: آب شیرین و برق قیمت مرجع جهانی ندارند: بازار داخلی (برای برق: شبکه) + مبادله‌ی مرزی/معاهده‌ای با ظرفیت اتصال یا حوضه‌ی مشترک. سایر ۲۹ کالا بازار مرجع جهانی دارند. این بند DEC-016 را اصلاح می‌کند (CHG-001 تأیید مستقل).
   Systems: MKT, RES, CLM, LOG, INF | Changeability: آسان

**AUTO-016** [CLAUDE (autonomous)] مالکیت تولید و سرمایه‌گذاری (بدون شرکت)
   EN: Production capacity is capital stock per (province, sector) with ownership shares {state, aggregate-private}; no firms, stocks or corporate simulation.
   FA: ظرفیت تولید به‌صورت موجودی سرمایه در (استان×بخش) با سهم مالکیت {دولتی، خصوصی-تجمیعی}. سهم دولتی را نظام اقتصادی/سیاست هر کشور تعیین می‌کند. سرمایه‌گذاری خصوصی تجمیعی تابع نرخ بازده مورد انتظار، اعتبار، نهادها و سیاست است؛ سرمایه‌گذاری دولتی از بودجه. شرکت، سهام و بورس شبیه‌سازی نمی‌شود.
   Systems: IND, ECO, FIN, AGR, RES | Changeability: متوسط

**AUTO-017** [CLAUDE (autonomous)] سازوکارهای ضدگلوله‌برفی (بدون جبران‌ساز مصنوعی)
   EN: Anti-snowball only through endogenous mechanisms (diminishing returns, maintenance, depletion, congestion, state-capacity ceilings, demographic transition, debt burden, diffusion lag, overextension cost); no catch-up bonuses.
   FA: فقط سازوکارهای درون‌زا: بازده نزولی سرمایه، هزینه‌ی نگهداری/استهلاک، تخلیه‌ی منابع، ظرفیت حمل و ازدحام، سقف ظرفیت دولت (بار حکمرانی)، گذار جمعیتی، بار بدهی و بهره، رقابت بر نهاده‌های کمیاب، تکان‌های بیرونی، اتکای واردات، تأخیر پیاده‌سازی فناوری و انتشار فناوری (کاهش شکاف از مسیر تقلید، نه امتیاز)، هزینه‌ی فرا-گسترش نظامی. هیچ جبران‌ساز مصنوعی وجود ندارد مگر با تأیید صریح.
   Systems: ECO, BAL, TEC, POP, WAR | Changeability: متوسط

**AUTO-018** [CLAUDE (autonomous)] مدل جمعیت
   EN: Cohort-component population per province (18 age bands x 2 sexes), skills at 3 education levels, social groups as share vectors; gravity-based migration with frictions; no individuals.
   FA: مدل هم‌گروه-مؤلفه (cohort-component) در هر استان: ۱۸ گروه سنی × ۲ جنس؛ زاد و ولد و مرگ‌ومیر تابع سطح زندگی، تغذیه، بهداشت، آموزش و شوک‌ها (جنگ، بلا، قحطی)؛ مهاجرت داخلی/خارجی با مدل جاذبه و اصطکاک؛ پناهندگان به‌صورت ذخیره‌ی جابه‌جاشده با بازگشت؛ مهارت در سه سطح آموزشی؛ گروه‌های اجتماعی به‌صورت بردار سهم (نه موجودیت).
   Systems: POP, HHD, MIL, ELE | Changeability: متوسط

**AUTO-019** [CLAUDE (autonomous)] مدل خانوار
   EN: Households as 5 income strata x urban/rural per province with income sources, expenditure baskets and separate living-standard indicators.
   FA: هر استان ۵ طبقه‌ی درآمدی × شهری/روستایی؛ منابع درآمد (دستمزد، خوداشتغالی تجمیعی، مستمری، انتقالات)، سبد مخارج (غذا، مسکن، انرژی، حمل‌ونقل، سلامت، آموزش، سایر)، شاخص‌های جدا برای سطح زندگی؛ برنامه‌های رفاهی و خدمات عمومی با ظرفیت محدود.
   Systems: HHD, POP, ECO, ELE, POL | Changeability: متوسط

**AUTO-020** [CLAUDE (autonomous)] معماری پول و نظام مالی
   EN: Aggregate monetary accounts per country (base money, broad money, credit, domestic/foreign debt, FX and gold reserves, policy rate, price index); institutional variants; banking only as an aggregate credit sector.
   FA: مجموعه‌های تجمیعی هر کشور: پایه‌ی پولی، پول گسترده، اعتبار، بدهی دولت (داخلی/ارزی)، ذخایر ارزی و طلا، نرخ سیاستی، شاخص قیمت؛ نهاد: بانک مرکزی با پارامتر استقلال، خزانه، هیئت ارزی/اتحادیه‌ی پولی/ارز خارجی به‌عنوان انواع نهادی. بانک تجاری فقط به‌شکل بخش اعتبار تجمیعی با وام‌های معوق و ریسک سیستمی.
   Systems: FIN, ECO, TRD | Changeability: متوسط

**AUTO-021** [CLAUDE (autonomous)] نرخ ارز و واحد حسابداری جهانی (GAU)
   EN: Global reference prices are quoted in a synthetic accounting unit (GAU, shown as USD-equivalent at scenario start); every currency has a rate to GAU; regimes: float, managed float, peg, currency board, union, foreign-currency use.
   FA: واحد حسابداری جهانی مصنوعی GAU (در لحظه‌ی شروع هر سناریو برای خوانایی هم‌ارز دلار آمریکای آن سال تعریف می‌شود ولی ارز هیچ کشوری نیست). نرخ هر ارز نسبت به GAU است؛ نرخ‌های متقاطع مشتق‌اند. رژیم‌ها: شناور، شناور مدیریت‌شده، میخکوب، هیئت ارزی، اتحادیه‌ی پولی، استفاده از ارز خارجی. نرخ شناور با تعدیل جزئی نسبت به بنیان‌ها (تراز، تفاضل تورم/بهره، ریسک، ذخایر) و فشار تجمیعی سفته‌بازی.
   Systems: FIN, MKT, TRD, UIX | Changeability: متوسط

**AUTO-022** [CLAUDE (autonomous)] کشف قیمت و نمودار
   EN: Weekly periodic clearing (partial equilibrium on aggregated offer curves), contracts consume committed volumes first; smallest chart interval = 1 week; empty periods carry forward close with zero volume and a no-trade flag; volume = executed physical quantity only.
   FA: تسویه‌ی دوره‌ای هفتگی (تعادل جزئی با منحنی‌های عرضه/تقاضای تجمیعی هر کشور) برای بازار داخلی و مرجع جهانی؛ قراردادهای دوجانبه ابتدا حجم‌های متعهد را مصرف می‌کنند و بعد بازار لحظه‌ای تسویه می‌شود. مشاهده‌ی قیمت = قیمت تسویه‌ی هفتگی + اجرای تحویل قراردادها؛ کوچک‌ترین بازه‌ی نمودار هفته است و وضوح نمایش داده می‌شود. بدون معامله: کندل با ادامه‌ی بسته‌شدن قبلی و حجم صفر و برچسب «بدون معامله»؛ حجم = مقدار فیزیکی اجراشده (نه پیشنهاد/مذاکره‌ی ناتمام).
   Systems: MKT, TRD, UIX | Changeability: متوسط

**AUTO-023** [CLAUDE (autonomous)] چرخه‌ی قرارداد دوجانبه و تسویه
   EN: Contract lifecycle: proposal, counter, signed, scheduled, dispatched (goods move to an in-transit ledger), delivered (title and inventory transfer), settled, closed or defaulted; commitment checked softly at signing, hard at dispatch.
   FA: وضعیت‌ها: پیشنهاد ← پیشنهاد متقابل ← امضا ← زمان‌بندی ← ارسال (کالا از موجودی فروشنده به دفتر «در-راه» می‌رود) ← تحویل (مالکیت و موجودی خریدار) ← پرداخت/تسویه (تبدیل ارز با نرخ تحویل یا بند ثابت‌شده) ← بسته‌شدن؛ یا نکول/فسخ با جریمه. سقف تعهد در امضا نرم و در ارسال سخت بررسی می‌شود.
   Systems: TRD, MKT, FIN, LOG | Changeability: دشوار پس از پیاده‌سازی

**AUTO-024** [CLAUDE (autonomous)] طبقه‌بندی حکومت و قانون اساسی پارامتری
   EN: Government forms are presets over a constitution-parameter vector (executive selection, tenure, legislature, confidence, veto points, emergency powers, judicial review, regional autonomy, amendment threshold, civil-military relations), not reskins.
   FA: ۹ شکل پیش‌تنظیم: جمهوری پارلمانی، ریاستی، نیمه‌ریاستی، سلطنت مشروطه، سلطنت مطلقه، تک‌حزبی، نظامی، فدرال (به‌صورت ویژگی)، دیگر. هر کدام مجموعه‌ای از پارامترها: انتخاب قوه‌ی مجریه، مدت/تعداد دوره، ساختار قوه‌ی مقننه، اعتماد/عدم اعتماد، نقاط وتو، اختیارات اضطراری، بازبینی قضایی، خودمختاری مناطق، آستانه‌ی اصلاح قانون اساسی، روابط مدنی-نظامی.
   Systems: GOV, ELE, POL | Changeability: آسان

**AUTO-025** [CLAUDE (autonomous)] نظام‌های انتخاباتی و مدل حزب
   EN: Electoral-system catalogue (list PR, FPTP, mixed, ranked, indirect, controlled, non-electoral succession); districts are province groups; party ideology has 5 dimensions; voter groups from strata/occupation/region.
   FA: کاتالوگ: تناسبی فهرستی (D'Hondt/Sainte-Laguë)، اکثریتی تک‌نماینده (FPTP)، ترکیبی، رتبه‌ای/ترجیحی، غیرمستقیم/کالج انتخاباتی، انتخابات کنترل‌شده، جانشینی غیرانتخابی. حوزه‌ها بر پایه‌ی استان/مجموعه‌ی استان. ایدئولوژی حزب ۵ بُعد: مداخله‌ی اقتصادی، اجتماعی-فرهنگی، بازبودن/ملی‌گرایی، اقتدار-آزادی، تمرکز-خودمختاری منطقه‌ای. گروه‌های رأی‌دهنده از طبقات، شغل، منطقه؛ اطلاعات هویتی فقط اگر داده‌ی سناریو پشتیبانی کند و خنثی.
   Systems: ELE, GOV, POP, SCN | Changeability: آسان

**AUTO-026** [CLAUDE (autonomous)] چرخه‌ی سیاست‌گذاری، ناآرامی و کودتا/انقلاب
   EN: Policy lifecycle has 8 stages; unrest is an escalation ladder; coups/revolutions require structural preconditions (military loyalty, elite cohesion, legitimacy, crisis, organization, external pressure) before any seeded draw.
   FA: چرخه‌ی سیاست در ۸ مرحله (پیشنهاد، رایزنی، واکنش احزاب، تصویب، تأیید اجرایی، اجرای اداری، تبعیت/اجرا، واکنش عمومی و بازنگری). نردبان ناآرامی: نارضایتی ← اعتراض ← اعتصاب/نافرمانی ← شورش ← ناآرامی منطقه‌ای ← سازمان‌یافته. کودتا/انقلاب فقط وقتی شروط ساختاری (وفاداری ارتش، انسجام نخبگان، مشروعیت، بحران اقتصادی، سازمان، فشار بیرونی) هم‌زمان برقرار باشند احتمال دارند؛ قرعه‌ی بذردار بعد از برقراری شروط.
   Systems: POL, GOV, ELE, EVT, BAL | Changeability: آسان

**AUTO-027** [CLAUDE (autonomous)] دیپلماسی، معاهدات و تحریم
   EN: Relationship = vector (opinion, trust, strategic alignment, threat perception, influence, dependency) + decaying memory ledger; 12 treaty types; sanctions/embargoes in scope, black market excluded.
   FA: بردار رابطه (نظر، اعتماد، همسویی راهبردی، ادراک تهدید، نفوذ دیپلماتیک، وابستگی) + دفتر حافظه با میرایی؛ اعتبار بین‌المللی در ابعاد: پایبندی قرارداد، پایبندی معاهده، بازپرداخت بدهی، ثبات دیپلماتیک (و صلح‌بانی در صورت وجود). کاتالوگ ۱۲ معاهده: اتحاد، پیمان دفاعی، عدم تجاوز، تجاری، حق عبور، حق پایگاه، محدودیت تسلیحات، تبادل فناوری، تأمین منبع، بدهی/غرامت، صلح، تضمین حاکمیت. تحریم/تحریم تجاری/کنترل صادرات شامل است؛ قاچاق و بازار سیاه خارج از محدوده.
   Systems: DIP, TRD, ORG, AIC | Changeability: متوسط

**AUTO-028** [CLAUDE (autonomous)] سازمان‌های بین‌المللی
   EN: Organizations are parameterized (membership, voting rule, binding vs advisory powers, budget); UN-like body with council/veto; regional, trade, defense and issue bodies; simplified observer/peacekeeping missions (P2).
   FA: انواع: سازمان جهانی با شورای محدود و حق وتو + مجمع، سازمان‌های منطقه‌ای، بلوک‌های تجاری/اتحادیه‌ی گمرکی، سازمان‌های دفاعی، آژانس‌های موضوعی. قواعد رأی پارامتری (یک‌کشور-یک‌رأی، وزنی، اکثریت ویژه، وتو، اجماع). تصمیمات عمدتاً توصیه‌ای؛ الزام فقط برای حوزه‌هایی که با معاهده‌ی عضویت صریحاً پذیرفته شده. حل اختلاف، تحریم جمعی، و مأموریت ناظر/صلح‌بانی ساده با مأموریت، بودجه، نیرو و رضایت (اولویت P2).
   Systems: ORG, DIP, WAR, ECO | Changeability: آسان

**AUTO-029** [CLAUDE (autonomous)] سطح انتزاع نظامی
   EN: Smallest map-order entity is a Formation (division-equivalent / task force / air wing); armies and theater commands aggregate formations; smaller units exist only in menus.
   FA: شاخه‌ها: زمینی، دریایی، هوایی؛ پشتیبانی (لجستیک، مهندسی، پدافند) به‌صورت ویژگی/موجودی. کوچک‌ترین موجودیت فرمان‌پذیر روی نقشه «سازند» (Formation) معادل لشکر/گروه ناو/بال هوایی؛ ارتش/قرارگاه تئاتر تجمیع‌کننده؛ یگان‌های کوچک‌تر فقط داخل منوها.
   Systems: MIL, WAR, UIX | Changeability: دشوار پس از پیاده‌سازی

**AUTO-030** [CLAUDE (autonomous)] جداسازی سه سیستم پیشرفت
   EN: Country technology, military doctrine and commander skills are three separate progression subsystems sharing only the generic effect-modifier framework.
   FA: سه زیرسیستم جدا با مدل داده و به‌روزرسانی متفاوت: فناوری (سطح کشور، پژوهش و انتشار، قابلیت پیوسته + آستانه‌ی گشایش)، دکترین (سطح سازمان نظامی، انتخاب و آموزش، تغییر کند و پرهزینه)، فرماندهان (سطح فرد، تجربه/ارتقا/ویژگی). فقط یک چارچوب مشترک «اصلاح‌گر اثر» (modifier) با قواعد انباشت و UI نمایش پیش‌نیازها در KRN/UIX.
   Systems: TEC, MIL, KRN, UIX | Changeability: متوسط

**AUTO-031** [CLAUDE (autonomous)] مدل جنگ و حل نبرد
   EN: War state machine with Lanchester-style attrition and explicit modifiers (terrain, supply, training, tech, doctrine, morale, fortification, surprise, fatigue, weather, leadership, intel), bounded seeded randomness, command friction; control, ownership, administration and resistance are distinct.
   FA: ماشین حالت جنگ (تنش ← بحران ← اعلان/شروع ← بسیج ← عملیات ← آتش‌بس ← مذاکره ← صلح ← اشغال ← خروج ← بازسازی). نبرد: تحلیل رفتاری از نوع لنچستر با تعدیل‌گرهای زمین، تدارکات، آموزش، فناوری، دکترین، روحیه، استحکامات، غافلگیری، خستگی، آب‌وهوا، رهبری و اطلاعات؛ مؤلفه‌ی تصادفی کراندار با بذر. اصطکاک فرماندهی و تأخیر دستور در مقیاس بزرگ. کنترل نظامی، مالکیت حقوقی، اداره و مقاومت جدا هستند.
   Systems: WAR, MIL, LOG, AIC | Changeability: آسان

**AUTO-032** [CLAUDE (autonomous)] سلاح هسته‌ای و کشتار جمعی (خارج از پایه‌ی محدوده)
   EN: Nuclear/WMD systems are excluded; only a scenario attribute 'strategic deterrent {none, limited, full}' feeds threat perception and deterrence credibility (no usage mechanics).
   FA: سامانه‌ی هسته‌ای/کشتار جمعی از پایه‌ی محدوده خارج است. تنها یک ویژگی‌ی داده‌ای «توان بازدارندگی راهبردی {ندارد، محدود، کامل}» در داده‌ی سناریو وجود دارد که فقط وارد ادراک تهدید و اعتبار بازدارندگی (DIP) می‌شود؛ مکانیک استفاده/حمله ندارد. سؤال از شما: آیا مدل‌سازی هسته‌ای می‌خواهید؟ (OQ-002، غیرمسدودکننده).
   Systems: DIP, SCN, WAR | Changeability: آسان (با تأیید کاربر)

**AUTO-033** [CLAUDE (autonomous)] مدل لجستیک
   EN: Multimodal weighted graph with capacity/time/cost/congestion; weekly priority-based flow allocation (not full LP); military supply uses the same graph.
   FA: گراف چندحالته (جاده، ریل، دریا، رودخانه، هوا، لوله) با ظرفیت، زمان، هزینه، ازدحام و گذرگاه‌های انتقال؛ مسیرهای محاسبه‌شده با کوتاه‌ترین مسیر وزنی و تخصیص اولویت‌دار هفتگی؛ نگهداری و آسیب؛ تدارکات نظامی (دپو، مصرف سوخت/مهمات/غذا/قطعات) روی همان گراف. هزینه‌ی حمل شامل وزن/حجم/فسادپذیری/ریسک.
   Systems: LOG, TRD, MKT, WAR, INF | Changeability: متوسط

**AUTO-034** [CLAUDE (autonomous)] مدل گلوگاه‌های راهبردی
   EN: Chokepoints are graph nodes/edges with four roles (territory owner, operator, passage controller, dependent), access rules, tolls and disruption states; closure effects come via rerouting cost/time and risk premia, never teleportation.
   FA: هر گلوگاه گره/یال در گراف با چهار نقش جدا: مالک قلمرو، بهره‌بردار، کنترل‌کننده‌ی عبور، وابسته. حقوق دسترسی، عوارض، معاهده‌ی عبور، بازرسی؛ حالت‌های اختلال (ازدحام، حادثه، بسته‌شدن، محاصره، آسیب، محدودیت سیاسی، بازگشایی). اثر بسته شدن از مسیریابی مجدد با هزینه/زمان بیشتر و هزینه‌ی ریسک/بیمه به قیمت و تحویل می‌رسد؛ هیچ تله‌پورتی.
   Systems: LOG, DIP, ORG, WAR, MKT | Changeability: متوسط

**AUTO-035** [CLAUDE (autonomous)] مکان‌یابی خودکار پروژه‌ها
   EN: Sites are scored on a ~5 km candidate grid (lazy per-province cache) with hard constraints, a transparent soft-score breakdown, rejection reasons and alternatives; only built-project coordinates are persisted.
   FA: شبکه‌ی نامزد مکان ≈ ۵ کیلومتر (≈ ۱۱ میلیون سلول خشکی؛ محاسبه‌ی کاهلانه و کش در هر استان)؛ قیود سخت (شیب، آب ناوبری برای بندر، نهاده‌ها برای نیروگاه، آب، تجهیزات، حفاظت‌شده)، امتیاز نرم (دسترسی، شبکه‌ی خدماتی، نیروی کار، تقاضا، نزدیکی به سکونتگاه، محیط‌زیست) با تفکیک امتیاز؛ دلایل رد و مکان‌های جایگزین؛ فقط مختصات پروژه‌ی ساخته‌شده ذخیره می‌شود.
   Systems: INF, GEO, URB, LOG | Changeability: متوسط

**AUTO-036** [CLAUDE (autonomous)] رشد شهری (شبیه‌سازی) در برابر تولید جزئیات شهری (تصویر)
   EN: INF simulates urban growth numerically; URB generates streets/buildings/districts procedurally (seeded, constrained by real location, density and era) consistent with INF numbers; OSM is not baseline.
   FA: دو لایه‌ی جدا: INF رشد شهری را عددی شبیه‌سازی می‌کند (تقاضای مسکن، کاربری، پوشش خدمات، تراکم، ازدحام)؛ URB با تولید رویه‌ای بذردار و با قیدهای مکان واقعی (ساحل، رود، تراکم، دوره‌ی تاریخی) خیابان‌ها/ساختمان‌ها/محله‌ها را می‌سازد و با همان اعداد سازگار نگه می‌دارد. OSM/ODbL پایه نیست؛ بررسی مجوز و استفاده فقط برای سناریوی مدرن در آینده (اختیاری).
   Systems: URB, INF, GEO, UIX | Changeability: متوسط

**AUTO-037** [CLAUDE (autonomous)] واگذاری استان به استاندار
   EN: Governor delegation uses a policy envelope (goals, budget ceiling, construction priorities, tax/service constraints) with a few governor traits, periodic reporting and central intervention/recall.
   FA: بازیکن اهداف، سقف بودجه، اولویت ساخت و قیود مالیات/خدمات را تنظیم می‌کند؛ استاندار با ویژگی‌های محدود (شایستگی، وفاداری، دانش محلی) تصمیم‌های درون‌پوشش می‌گیرد، گزارش دوره‌ای می‌دهد و بازیکن می‌تواند مداخله یا پس‌گیری کند. تنش مرکز-منطقه با خودمختاری و انتقال‌های مالی.
   Systems: INF, POL, ECO | Changeability: آسان

**AUTO-038** [CLAUDE (autonomous)] اقلیم، آب و بلایا
   EN: Climate normals per province + seeded stochastic weather + condition-driven hazards (damage = exposure x vulnerability x preparedness); water basins are a graph (flows, reservoirs, aquifers, allocation, treaties); CLM owns water.
   FA: هنجارهای اقلیمی هر استان (منطقه‌ی اقلیمی، دما/بارش فصلی) + فرایند آب‌وهوای تصادفی بذردار در سطح استان (روزانه/هفتگی) + مخاطرات (خشکسالی، سیل، طوفان، موج گرما، آتش‌سوزی) تابع شرایط؛ پیامد = مواجهه×آسیب‌پذیری×آمادگی. حوضه‌های آبی گرافی (سطح حوضه‌ی هیدرولوژیک) با جریان، مخازن، آبخوان، تخصیص و اثر بالادست/پایین‌دست و معاهدات؛ فرسایش تدریجی خاک و روند دما فقط از پارامترهای سناریو.
   Systems: CLM, AGR, RES, INF, DIP | Changeability: متوسط

**AUTO-039** [CLAUDE (autonomous)] مدل فناوری
   EN: Technology = continuous capability level per domain with unlock thresholds; research capacity, skills, adoption, diffusion channels and practical productivity are distinct; diminishing returns and implementation lag.
   FA: ترکیبی: برای هر حوزه (کشاورزی، صنعت، مواد، انرژی، حمل‌ونقل، پزشکی، آموزش، ارتباطات، اداره، نظامی) سطح قابلیت پیوسته + آستانه‌های گشایش. جدا: ظرفیت پژوهش، مهارت/آموزش، توان صنعتی، پذیرش، انتشار (کانال‌ها: پژوهش داخلی، مجوز/معاهده، واردات ماشین، آموزش، تقلید) و بهره‌وری عملی. بازده نزولی، هزینه‌ی نگهداری، تأخیر پیاده‌سازی؛ پیشرو می‌تواند برتری را از دست بدهد.
   Systems: TEC, IND, AGR, MIL, HHD | Changeability: متوسط

**AUTO-040** [CLAUDE (autonomous)] مدل اطلاعات و دانسته‌ها
   EN: Knowledge records carry estimate, confidence, timestamp, source and delay; observer-relative views for player and AI; baseline intel = public info + diplomatic/military/economic reporting; covert operations excluded.
   FA: هر مقدار دانسته‌شده رکوردی با (برآورد، بازه‌ی اطمینان، زمان، منبع، تأخیر)؛ نمای وابسته به ناظر برای بازیکن و AI؛ اطلاعات عمومی (آمار رسمی، بودجه، قیمت، معاهده، رزم‌آرایی قابل‌مشاهده، نتایج انتخابات) و نامطمئن (قدرت نیروها، ذخایر پنهان). قابلیت‌های پایه: گزارش دیپلماتیک، شناسایی نظامی، تحلیل اقتصادی. عملیات پنهان/خرابکاری/سرقت فناوری/ضدجاسوسی خارج از پایه‌ی محدوده (OPT).
   Systems: KNW, AIC, UIX, WAR, DIP | Changeability: متوسط

**AUTO-041** [CLAUDE (autonomous)] هستی‌شناسی رویداد و تولید خبر
   EN: Events are state-change records with causes, severity, scope, confidence and links; append-only archive; news from templates over structured facts (no runtime LLM); random events only as condition-driven seeded processes.
   FA: رویداد = تغییر حالت معنادار با علت‌ها (ارجاع به حالت/سیستم)، شدت، دامنه، مدت، اطمینان و پیامدها؛ زنجیره‌ی علّی ثبت و قابل‌پیمایش؛ جلوگیری از حلقه‌ی بی‌نهایت با عمق/سردسازی؛ اولویت‌بندی برای اعلان‌ها؛ آرشیو append-only. خبر از قالب‌های ساخت‌یافته (بدون LLM در زمان اجرا) و حقیقت/برآورد/شایعه جدا. رویداد تصادفی فقط در قالب فرایندهای بذردار مبتنی بر شرایط.
   Systems: EVT, UIX, KNW | Changeability: آسان

**AUTO-042** [CLAUDE (autonomous)] معماری AI کشورها و عدالت
   EN: Utility + goal-planner hybrid per domain, personality as parameter vector, decaying memory, logged explanations (top factors + alternatives); AI uses the same Command Bus, rules and observer views as the player; strategic review quarterly, tactical monthly, reactive with cooldown, staggered by country.
   FA: سلسله‌مراتب: هدف راهبردی ← سیاست ملی ← طرح میان‌مدت ← تصمیم تاکتیکی ← واکنش فوری. ترکیب امتیاز مطلوبیت (utility) با برنامه‌ریز هدفمحور در هر حوزه؛ شخصیت = بردار پارامتر (ریسک‌پذیری، بازبودن تجاری، جاه‌طلبی ارضی، محافظه‌کاری نهادی، ترجیح اتحاد، وضعیت نظامی، اولویت داخلی) نه برچسب ثابت؛ حافظه با میرایی؛ توضیح = عوامل اصلی + گزینه‌های بررسی‌شده. AI و بازیکن از یک Command Bus و همان قواعد/نمای دانش استفاده می‌کنند. زمان‌بندی: بازنگری راهبردی فصلی، تاکتیکی ماهانه، و واکنشی رویدادمحور با سردسازی؛ تأخیر شروع هر کشور پخش می‌شود. تنظیم پارامترها آفلاین در آزمایشگاه شبیه‌سازی.
   Systems: AIC, KRN, KNW, EVT | Changeability: دشوار پس از پیاده‌سازی

**AUTO-043** [CLAUDE (autonomous)] مدل سه‌لایه‌ی سرزمین
   EN: Each territory has three independent layers: legal/recognized sovereignty, de-facto control/occupation/administration, and a set of claims; province/city IDs are stable and never recycled through splits, merges and transfers.
   FA: هر قطعه‌ی سرزمینی سه لایه‌ی مستقل دارد: حاکمیت حقوقی/به‌رسمیت‌شناخته‌شده، کنترل/اشغال/اداره‌ی عملی، و ادعاها (مجموعه). شناسه‌ی استان/شهر پایدار و هرگز بازیافت نمی‌شود؛ تقسیم/ادغام/انتقال با ثبت تاریخچه‌ی هویت. موارد مرزی: برون‌مرز/درون‌مرز، جزیره، پایتخت مشترک، منطقه‌ی مورد مناقشه.
   Systems: TER, CTY, GEO, WAR, SCN | Changeability: دشوار

**AUTO-044** [CLAUDE (autonomous)] ردپای منبع، سطح اطمینان داده و فهرست منابع پیشنهادی
   EN: Every scenario value carries source, year, confidence tier {documented, estimated, model-derived, illustrative, unknown} and version; unknown stays unknown; candidate sources require a license audit before adoption.
   FA: هر مقدار داده‌ی سناریو دارای منبع، سال، اطمینان {مستند، برآورد، مشتق از مدل، مثال/نمادین، نامعلوم} و نسخه است؛ مقدار نامعلوم «نامعلوم» نمایش داده می‌شود. نامزدهای منبع (مشروط به ممیزی مجوز، چون برخی ممکن است غیرتجاری یا share-alike باشند): Natural Earth (مرزها/استان‌ها/فیزیکی)، GeoNames، World Bank WDI، UN WPP، Maddison Project، Penn World Table، FAOSTAT، USGS، EIA، CIA Factbook، COW، V-Dem، HydroSHEDS، Köppen-Geiger، WorldClim، ETOPO. هیچ‌کدام تا پایان ممیزی مجوز تأیید نیست.
   Systems: SCN, GEO, RES, POP, ECO | Changeability: آسان

**AUTO-045** [CLAUDE (autonomous)] سیاست نام‌گذاری موقت برای مناطق مورد مناقشه
   EN: Tentative naming policy: internationally standard names per map source, visible aliases, hatch pattern and note for disputed areas, claims overlay; open question OQ-004.
   FA: موقت: نام استاندارد بین‌المللی رایج در منبع نقشه (Natural Earth/GEGN) برای انگلیسی و نام متعارف زبان رابط در ترجمه‌ها؛ مرزهای مورد مناقشه با الگوی هاشور و یادداشت؛ لایه‌ی ادعاها. این موضوع حساس است و سؤال از شما در OQ-004 ثبت شد (غیرمسدودکننده).
   Systems: GEO, SCN, UIX | Changeability: آسان

**AUTO-046** [CLAUDE (autonomous)] پشته‌ی فناوری
   EN: TypeScript strict, pnpm workspaces, Vite, Vitest + fast-check, Playwright, ESLint + dependency-cruiser, zod for non-hot-path schemas; versions pinned in the P02 spike.
   FA: TypeScript (strict) در مخزن یکپارچه‌ی pnpm؛ ساخت با Vite؛ آزمون Vitest + fast-check؛ E2E با Playwright؛ ESLint + dependency-cruiser برای مرزهای ماژول؛ اعتبارسنجی طرح با zod (خارج از حلقه‌های داغ). نسخه‌ها در اسپایک P02 پین می‌شوند.
   Systems: FND, KRN, UIX, PRF | Changeability: دشوار پس از P04

**AUTO-047** [CLAUDE (autonomous)] پلتفرم و بسته‌بندی
   EN: Electron desktop (Windows primary, macOS/Linux secondary); browser build only for development; mouse+keyboard only.
   FA: دسکتاپ با Electron (ویندوز اصلی؛ macOS/Linux ثانویه) به‌دلیل Chromium یکپارچه (WebGL2، Worker، حافظه)؛ نسخه‌ی مرورگر فقط ابزار توسعه/دمو. ورودی ماوس+کیبورد؛ بدون کنترلر/موبایل.
   Systems: REL, FND, UIX | Changeability: متوسط

**AUTO-048** [CLAUDE (autonomous)] نخ‌ها و جریان داده بین شبیه‌سازی و رابط
   EN: Simulation runs in its own Worker and is the only owner of authoritative state; UI sends validated command messages and receives read-only view-model snapshots/deltas; SharedArrayBuffer only if the spike proves it necessary.
   FA: شبیه‌سازی در Worker جدا (در Node: worker_threads) و تنها مالک حالت معتبر؛ UI فرمان‌ها را به‌صورت پیام اعتبارسنجی‌شده می‌فرستد و نمای فقط‌خواندنی (view-model/snapshot/دلتا) دریافت می‌کند؛ SharedArrayBuffer فقط اگر اسپایک کارایی لازم دانست.
   Systems: KRN, UIX, SAV, PRF | Changeability: متوسط

**AUTO-049** [CLAUDE (autonomous)] ذخیره‌ی حالت و شناسه‌ها
   EN: Authoritative state is struct-of-arrays typed arrays per entity type; stable IDs plus dense indices (never recycled); float64 in canonical SI-based units with conservation tolerance 1e-9 relative.
   FA: حالت معتبر به‌صورت SoA (Float64Array/Int32Array/Uint16Array...) به‌ازای هر نوع موجودیت؛ شناسه‌ی پایدار رشته‌ای/عددی برای پایداری و ذخیره + اندیس چگال برای محاسبه؛ هرگز بازیافت نمی‌شود. مقادیر پولی/مقداری float64 در واحدهای متعارف (SI: تن، مگاوات‌ساعت، میلیون متر مکعب، کیلومتر، کیلومتر مربع، روز) با کنترل پایستگی با تلرانس نسبی ۱e-9.
   Systems: KRN, SAV, PRF | Changeability: دشوار پس از P04

**AUTO-050** [CLAUDE (autonomous)] سیاست قطعیت (Determinism)
   EN: Determinism required within one build/platform (state hash every N days); cross-platform near-determinism via custom deterministic math in sensitive paths; no Math.random/Date.now in sim-core; seeded per-system/per-entity PRNG; ID-ordered iteration.
   FA: قطعیت در یک ساخت و پلتفرم الزامی (هش حالت هر N روز)؛ بین پلتفرم‌ها «شبه‌قطعی» با ریاضی دترمینیستیک سفارشی (exp/log/pow) در مسیرهای حساس؛ ممنوعیت Math.random/Date.now در sim-core با ESLint؛ PRNG بذردار per-system/per-entity؛ ترتیب پیمایش بر اساس شناسه. ناقطعی‌ها (UI، زمان‌سنجی) صراحتاً جدا هستند.
   Systems: KRN, TIM, TST, SAV | Changeability: دشوار

**AUTO-051** [CLAUDE (autonomous)] مدل زمان و رده‌های به‌روزرسانی
   EN: Base tick = 1 day; cadence tiers daily/weekly/monthly/quarterly/annual/event-driven; rendering interpolates; speeds pause,1,3,7,30 days/s,max (target >=30 d/s, minimum acceptance 12 d/s); no fidelity loss by distance from the player.
   FA: گام پایه ۱ روز (تقویم میلادی پیش‌گویانه)؛ رده‌ها: روزانه (حرکت، نبرد، مصرف تدارکات، اجرای فرمان، پیشروی مخاطرات، تحویل قرارداد، بررسی بحران)، هفتگی (تولید/موجودی، جریان حمل، تسویه‌ی بازار، ساخت‌وساز)، ماهانه (بودجه، جمعیت/مهاجرت، خانوار، ارز، AI تاکتیکی، پیشرفت اجرای سیاست)، فصلی (AI راهبردی، شاخص‌های کلان، تجدید بدهی، به‌روزرسانی اطلاعات)، سالانه (چرخه‌ی بودجه، پیری، فناوری/انتشار، حساب‌های ملی)، رویدادمحور (انتخابات، کودتا، انقضای معاهده، بلایا). رندر با درون‌یابی بین گام‌ها. سرعت‌ها: وقفه، ۱، ۳، ۷، ۳۰ روز بر ثانیه و «حداکثر» (هدف ≥ ۳۰ روز/ثانیه؛ حداقل پذیرش ۱۲ روز/ثانیه).
   Systems: TIM, KRN, PRF | Changeability: متوسط

**AUTO-052** [CLAUDE (autonomous)] طراحی زمان‌بند و ترتیب قطعی
   EN: Systems declare read/write sets; scheduler builds a DAG; per-day order: apply scheduled commands (time, priority, id), run systems in topological order reading double-buffered published state, apply a deterministic cross-system effects queue, check invariants, publish events/views.
   FA: هر سیستم مجموعه‌ی خواندنی/نوشتنی را اعلام می‌کند؛ زمان‌بند گراف وابستگی (DAG) می‌سازد؛ گام روز: ۱) اعمال فرمان‌های زمان‌بندی‌شده به ترتیب (زمان، اولویت، شناسه) ۲) اجرای سیستم‌ها طبق ترتیب توپولوژیک با خواندن از نمای منتشرشده‌ی گام قبل برای سیستم‌های هم‌مرتبه (دوبافری) ۳) صف اثرات میان‌سیستمی با اعمال قطعی ۴) بررسی ثابت‌ها (در حالت اشکال‌یابی) ۵) انتشار رویدادها/نماها.
   Systems: TIM, KRN | Changeability: دشوار

**AUTO-053** [CLAUDE (autonomous)] موتور نقشه
   EN: MapLibre GL JS first behind an abstract RenderMap interface; P02 spike gates: >=60 FPS with >=4,000 province polygons and >=2,000 dynamic symbols, 4,500-province recolor <=16 ms; fallback custom PixiJS renderer.
   FA: اول MapLibre GL JS (BSD) با سبک داده‌محور و لایه‌های سفارشی بازی؛ معیارهای اسپایک P02: ≥ ۶۰ فریم بر ثانیه با ≥ ۴٬۰۰۰ چندضلعی استان و ≥ ۲٬۰۰۰ نماد پویا روی سخت‌افزار هدف، به‌روزرسانی رنگ ۴٬۵۰۰ استان ≤ ۱۶ms؛ در صورت شکست جایگزین رندر سفارشی با PixiJS پشت یک رابط انتزاعی لایه‌ی رندر نقشه.
   Systems: GEO, UIX, ART, URB | Changeability: متوسط تا P05

**AUTO-054** [CLAUDE (autonomous)] منابع جغرافیایی، تفکیک استان و تصویر نقشه
   EN: Spatial simulation unit = admin-1 province (~4,500 worldwide; tiny states = 1 province) plus a ~5 km candidate grid for siting/resources; display EPSG:3857, geodesic/equal-area for measurements; base data public-domain first.
   FA: واحد شبیه‌سازی مکانی = استان سطح ۱ (≈ ۴٬۵۰۰ در جهان مدرن؛ کشورهای کوچک = یک استان) + شبکه‌ی نامزد ≈ ۵ کیلومتر برای مکان‌یابی و منابع. نمایش Web Mercator؛ محاسبه‌ی مساحت/فاصله با مرجع مساحت‌برابر/ژئودزیک. داده‌ی پایه: Natural Earth و منابع مشابه دامنه‌ی عمومی؛ مرزهای تاریخی سناریو پس از ممیزی مجوز.
   Systems: GEO, CTY, RES, INF | Changeability: دشوار

**AUTO-055** [CLAUDE (autonomous)] چارچوب رابط و نمودار
   EN: React + Zustand over read-only view-model snapshots; OHLC/volume with lightweight-charts (attribution required), time series with uPlot.
   FA: React + Zustand؛ نمودار کندل/حجم با lightweight-charts (TradingView، Apache-2.0؛ نیازمند درج انتساب) و سری‌های زمانی با uPlot؛ رابط فقط نمای فقط‌خواندنی حالت را مصرف می‌کند.
   Systems: UIX, MKT | Changeability: متوسط

**AUTO-056** [CLAUDE (autonomous)] قالب ذخیره و مهاجرت نسخه
   EN: Versioned binary container (header, per-system chunks with checksums, compression, migration chain, forward-incompat detection, save museum, atomic autosave with rotating backups, crash recovery).
   FA: ظرف باینری نسخه‌دار: سرآیند (جادو، نسخه‌ی طرح، شناسه‌ی ساخت، شناسه/نسخه‌ی سناریو، بذر، تاریخ)، جدول بخش‌ها (هر سیستم یک بخش) با typed array و JSON فراداده، چک‌سام هر بخش، فشرده‌سازی (gzip/brotli؛ zstd در اسپایک ارزیابی شود)؛ زنجیره‌ی مهاجرت v(n)→v(n+1)؛ تشخیص ناسازگاری رو به جلو؛ «موزه‌ی ذخیره‌ها» برای آزمون هر نسخه؛ ذخیره‌ی خودکار و پشتیبان چرخشی با نوشتن اتمیک؛ بازیابی از خرابی.
   Systems: SAV, KRN, TST | Changeability: دشوار

**AUTO-057** [CLAUDE (autonomous)] ذخیره‌ی تاریخچه و بایگانی
   EN: Multi-resolution time series (weekly recent, monthly, yearly) preserving OHLC/volume semantics and disclosing resolution; append-only event archive; border/control snapshots at change points plus deltas for map replay.
   FA: سری‌های زمانی چندوضوحی (هفتگی اخیر؛ ماهانه؛ سالانه) با فشرده‌سازی که سمانتیک OHLC و حجم را حفظ می‌کند و وضوح را در نمودار اعلام می‌کند؛ آرشیو رویداد append-only؛ نمای مرزها/کنترل به‌صورت تصویر لحظه‌ای در نقاط تغییر + دلتا؛ بازپخش نقشه از همین‌ها.
   Systems: EVT, MKT, SAV, UIX | Changeability: متوسط

**AUTO-058** [CLAUDE (autonomous)] بودجه‌های کارایی و سخت‌افزار هدف (اولیه)
   EN: Initial targets (to be validated in P02): target laptop 6-core/16 GB/Iris-Xe-class; >=60 FPS world zoom (<=2,000 dynamic symbols); >=30 FPS city zoom; panel open <=100 ms; sim >=30 d/s (min 12); save <=10 s, load <=15 s after 100 years; total memory <=4 GB.
   FA: سخت‌افزار هدف: لپ‌تاپ میان‌رده‌ی ۲۰۲۲ (۶ هسته ≥ ۳ گیگاهرتز، ۱۶ گیگابایت، GPU یکپارچه در رده‌ی Iris Xe، SSD، ویندوز ۱۱)؛ حداقل: ۴ هسته و ۸ گیگابایت. بودجه‌ها: ≥ ۶۰ FPS نقشه در زوم جهان با ≤ ۲٬۰۰۰ نماد پویا؛ ≥ ۳۰ FPS در زوم شهر؛ تأخیر باز شدن پنل ≤ ۱۰۰ms؛ شبیه‌سازی ≥ ۳۰ روز/ثانیه (حداقل ۱۲) با همه‌ی ۲۰۰ کشور؛ ذخیره ≤ ۱۰ ثانیه و بارگذاری ≤ ۱۵ ثانیه پس از ۱۰۰ سال؛ حافظه‌ی کل ≤ ۴ گیگابایت. این اعداد در اسپایک‌های P02 اعتبارسنجی و با ADR بازنگری می‌شوند.
   Systems: PRF, KRN, GEO, SAV | Changeability: آسان

**AUTO-059** [CLAUDE (autonomous)] راهبرد آزمون، شواهد و بازبینی مستقل
   EN: Test pyramid (unit, property/invariant, integration, data, AI, economic reconciliation, long-run, E2E UI, save/load, performance, acceptance); evidence codes UT/PT/GR/IT/LR/PB/SS/E2E/RV/DA/DOC/LG/BA/MAN; regression test for every fixed bug; independent review for high-risk systems.
   FA: هرم: واحد، ویژگی‌محور (ثابت‌ها)، تجمیعی، داده، AI، تطبیق اقتصادی، بلندمدت، E2E رابط، ذخیره/بارگذاری، کارایی، پذیرش. کدهای شواهد: UT, PT, GR, IT, LR, PB, SS, E2E, RV, DA, DOC, LG, BA, MAN. هر باگ رفع‌شده آزمون رگرسیون می‌گیرد. «پیاده‌شده/آزمون‌شده/تأییدشده/پذیرفته‌شده» تعریف جدا دارند. سیستم‌های پرریسک (اقتصاد، تسویه‌ی بازار، تصمیم AI، ذخیره/بارگذاری، شبیه‌سازی بلندمدت) بازبینی مستقل می‌خواهند. آزمایشگاه شبیه‌سازی برای اجرای چنددهه و مقایسه‌ی اجراها.
   Systems: TST, BAL, INT, FND | Changeability: متوسط

**AUTO-060** [CLAUDE (autonomous)] بومی‌سازی و دسترس‌پذیری
   EN: i18n infrastructure from day one (externalized strings, locale formats); English required base, Persian (RTL) optional P2/P3; WCAG 2.1 AA, CVD-safe palettes verified automatically, text scale 75-200%, keyboard navigation.
   FA: زیرساخت i18n از ابتدا (رشته‌ها بیرونی، قالب‌بندی اعداد/تاریخ/ارز بر پایه‌ی locale)؛ انگلیسی زبان پایه‌ی الزامی؛ فارسی با RTL زبان دوم اختیاری با اولویت P2/P3 (OQ-003). دسترس‌پذیری: WCAG 2.1 AA برای متن، پالت ایمن برای کوررنگی (راستی‌آزمایی خودکار)، مقیاس متن ۷۵–۲۰۰٪، ناوبری کیبورد، تراکم قابل‌تنظیم، نمودارهای خوانا.
   Systems: UIX, ART | Changeability: آسان

**AUTO-061** [CLAUDE (autonomous)] سیاست‌های پلتفرمی: بدون تله‌متری، بدون مود، امنیت پایه
   EN: No telemetry or network calls; local logs plus manual diagnostics bundle; no mod API in 1.0 (content stays data-driven); Electron hardening, dependency vulnerability scanning, save checksums for corruption detection (not anti-cheat).
   FA: بدون تله‌متری یا شبکه‌ی خارجی (بازی آفلاین تک‌نفره)؛ فقط لاگ محلی و بسته‌ی تشخیصی دستی. بدون پشتیبانی مود در ۱٫۰ ولی محتوای داده‌محور. سخت‌سازی Electron (contextIsolation، بدون محتوای راه دور، CSP)، اسکن آسیب‌پذیری وابستگی‌ها، چک‌سام ذخیره برای تشخیص خرابی (نه ضدتقلب).
   Systems: FND, REL, SAV | Changeability: آسان

**AUTO-062** [CLAUDE (autonomous)] توزیع و سیاست مجوزها
   EN: All code/data/assets must be compatible with commercial release; auto-generated attribution file; baseline distribution = direct download, Steam optional; license audit before adopting any source.
   FA: فرض سخت‌گیرانه: همه‌ی کد، داده و دارایی‌ها باید با انتشار تجاری سازگار باشند؛ فایل انتساب خودکار تولید می‌شود؛ توزیع پایه = دانلود مستقیم؛ Steam اختیاری (OQ-001). ممیزی مجوز پیش از پذیرش هر منبع.
   Systems: SCN, GEO, REL, FND, ART | Changeability: متوسط

**AUTO-063** [CLAUDE (autonomous)] زبان اسناد و قراردادهای کد
   EN: Specs/ADRs in Persian with English identifiers; code, comments and commits in English.
   FA: مشخصات و ADR فارسی با شناسه‌ها و اصطلاحات فنی انگلیسی؛ کد، توضیحات کد و پیام commit انگلیسی؛ رشته‌های رابط انگلیسی پایه با ترجمه‌ی فارسی اختیاری.
   Systems: FND | Changeability: آسان

**AUTO-064** [CLAUDE (autonomous)] دامنه‌ی هنر و صدا
   EN: Illustrated map style from shaded relief + land-cover tint + layered textures; consistent SVG icon set; UI skin; assets tracked with source/license; minimal audio at P3.
   FA: سبک نقشه‌ی مصور با سایه‌روشن ارتفاعی، پوشش زمین رنگی و بافت‌های لایه‌ای؛ مجموعه‌ی آیکون SVG سازگار (منابع، ساختمان‌ها، سازندها، معاهدات، رویدادها)؛ پوسته‌ی رابط؛ تولید دارایی‌ها با ابزار/AI با ثبت منبع و مجوز. صدا حداقلی (بازخورد رابط، هشدارها، موسیقی محیطی) با اولویت P3 و فقط مجوزهای سازگار.
   Systems: ART, GEO, UIX, URB | Changeability: آسان

**AUTO-065** [CLAUDE (autonomous)] زبان محتوای وظایف WBS (عنوان فارسی + جزئیات انگلیسی)
   EN: WBS task text is English (title, description, output, acceptance, verification, expected result, obstacles) with a Persian title column; Persian is used for ledgers, guide, phases, milestones, names of systems/epics/features.
   FA: عنوان هر وظیفه (ستون «عنوان فارسی»)، نام سیستم/زیرسیستم، دفترهای تصمیم/ریسک/فرض/سؤال، راهنما، مراحل و نقاط عطف فارسی‌اند؛ توضیح، خروجی، معیار پذیرش، روش راستی‌آزمایی، نتیجه‌ی مورد انتظار و موانع هر وظیفه انگلیسی (آماده‌ی واگذاری مستقیم به عامل‌های AI و هم‌زبان با کد و فایل طراحی). در صورت درخواست شما، ترجمه‌ی فارسی ستون‌های انگلیسی در نسخه‌ی بعدی (v1.1) افزوده می‌شود.
   Systems: FND, INT | Changeability: آسان (ترجمه‌ی دسته‌ای ممکن است)

**AUTO-066** [CLAUDE (autonomous)] ترتیب نقطه‌عطف کارایی (M12) نسبت به یکپارچه‌سازی (M09)
   EN: Performance acceptance (M12) is evaluated on the full content build after integration, balance and data milestones; INT.ST does not wait for PRF.ST, REL.ST and INT.905 do.
   FA: گزینه‌ی ۲: پذیرش کارایی (PRF.ST، M12) بعد از یکپارچه‌سازی، توازن و داده‌ی کامل انجام می‌شود؛ INT.ST منتظر PRF.ST نمی‌ماند ولی REL.ST و INT.905 به PRF.ST وابسته‌اند. کارهای P28 هر سیستم همچنان پیش‌نیاز PRF.ST هستند.
   Systems: PRF, INT, REL | Changeability: متوسط (با تغییر نقطه‌عطف‌های P28)