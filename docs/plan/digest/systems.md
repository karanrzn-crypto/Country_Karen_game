# 14_SYSTEMS (40 data rows)

System | نام | Name | Phases | Anchors | Planned repo path | Authoring state | Tasks | Counted done | % done

FND | بنیان پروژه و معماری فنی | Foundations, governance & technical architecture | P01, P02, P03 | SPEC@P01, GATE@P01, ARCH@P02, REPO@P03, CI@P03, ST@P03 | repo root, tools/, docs/adr/, .github/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A2) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A2,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H2=0,0,I2/H2)

KRN | هسته‌ی شبیه‌سازی و مدل داده | Simulation kernel & data model | P01, P02, P04, P28 | SPEC@P01, SCHEMA@P04, API@P04, ST@P04 | packages/sim-core/src/kernel/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A3) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A3,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H3=0,0,I3/H3)

TIM | زمان و زمان‌بند شبیه‌سازی | Simulation clock & scheduler | P01, P02, P06, P28 | SPEC@P01, SCHEMA@P06, API@P06, ST@P06 | packages/sim-core/src/kernel/clock/, scheduler/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A4) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A4,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H4=0,0,I4/H4)

SAV | ذخیره/بارگذاری و تداوم کمپین | Save/load & campaign continuity | P01, P02, P04, P27, P28 | SPEC@P01, SCHEMA@P04, API@P04, ST@P27 | packages/sim-core/src/save/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A5) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A5,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H5=0,0,I5/H5)

PRF | کارایی و بهینه‌سازی | Performance & optimization | P01, P02, P28 | SPEC@P01, API@P02, ST@P28 | packages/tools/perf/, tests/perf/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A6) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A6,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H6=0,0,I6/H6)

TST | راهبرد آزمون، آزمایشگاه شبیه‌سازی و استاندارد شواهد | Test strategy, simulation lab & evidence standard | P01, P03, P29 | SPEC@P01, API@P03, ST@P29 | packages/test-utils/, packages/tools/sim-lab/, tests/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A7) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A7,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H7=0,0,I7/H7)

REL | مهندسی انتشار و توزیع | Release engineering & distribution | P01, P33 | SPEC@P01, ST@P33 | apps/desktop/, build/, docs/release/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A8) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A8,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H8=0,0,I8/H8)

GEO | جغرافیای واقعی، مرزها و داده‌ی نقشه | Real-world geography, borders & map data | P01, P02, P05, P28 | SPEC@P01, SCHEMA@P05, API@P05, ST@P05 | packages/sim-data/geo/, packages/render-map/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A9) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A9,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H9=0,0,I9/H9)

ART | دارایی‌های بصری و صوتی | Visual style, assets & audio | P01, P05, P26 | SPEC@P01, SCHEMA@P05, ST@P26 | assets/, packages/ui/theme/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A10) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A10,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H10=0,0,I10/H10)

URB | جزئیات شهری و نمای سطح شهر | Urban detail generation & city-level view | P01, P22, P26, P28 | SPEC@P01, SCHEMA@P22, API@P22, ST@P22 | packages/sim-core/src/systems/urban/, packages/render-map/city/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A11) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A11,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H11=0,0,I11/H11)

SCN | سناریوهای تاریخی و پایپ‌لاین داده | Historical scenarios & data pipeline | P01, P07, P23, P31 | SPEC@P01, SCHEMA@P07, API@P07, ST@P07 | packages/sim-data/scenario/, packages/tools/data-pipeline/, data/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A12) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A12,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H12=0,0,I12/H12)

CTY | مدل کشور/استان/شهر و چرخه‌ی حیات دولت | Country/province/city model & state lifecycle | P01, P08, P24, P26, P28 | SPEC@P01, SCHEMA@P08, API@P08, ST@P08, TICK@P08, CMD@P08, AI@P24 | packages/sim-core/src/systems/country/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A13) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A13,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H13=0,0,I13/H13)

TER | ادعای ارضی، جدایی، به‌رسمیت‌شناسی، الحاق و جانشینی | Territorial claims, secession, recognition & succession | P01, P21, P24, P26, P28 | SPEC@P01, SCHEMA@P21, API@P21, ST@P21, TICK@P21, CMD@P21, AI@P24 | packages/sim-core/src/systems/territory/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A14) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A14,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H14=0,0,I14/H14)

POP | جمعیت، نیروی کار و مهاجرت | Population, labor & migration | P01, P09, P24, P26, P28 | SPEC@P01, SCHEMA@P09, API@P09, ST@P09, TICK@P09 | packages/sim-core/src/systems/population/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A15) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A15,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H15=0,0,I15/H15)

HHD | اقتصاد خانوار، رفاه و خدمات عمومی | Household economy, welfare & public services | P01, P13, P24, P26, P28 | SPEC@P01, SCHEMA@P13, API@P13, ST@P13, TICK@P13, CMD@P13, AI@P24 | packages/sim-core/src/systems/household/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A16) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A16,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H16=0,0,I16/H16)

RES | منابع، ذخایر و استخراج | Resources, deposits & extraction | P01, P10, P24, P26, P28 | SPEC@P01, SCHEMA@P10, API@P10, ST@P10, TICK@P10, CMD@P10, AI@P24 | packages/sim-core/src/systems/resources/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A17) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A17,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H17=0,0,I17/H17)

AGR | کشاورزی و امنیت غذایی | Agriculture & food security | P01, P11, P24, P26, P28 | SPEC@P01, SCHEMA@P11, API@P11, ST@P11, TICK@P11, CMD@P11, AI@P24 | packages/sim-core/src/systems/agriculture/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A18) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A18,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H18=0,0,I18/H18)

CLM | اقلیم، آب، محیط‌زیست و بلایا | Climate, water, environment & disasters | P01, P10, P22, P24, P26, P28 | SPEC@P01, SCHEMA@P10, API@P10, ST@P10, TICK@P10, CMD@P10, AI@P24 | packages/sim-core/src/systems/climate/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A19) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A19,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H19=0,0,I19/H19)

INF | زیرساخت، رشد شهری، مکان‌یابی خودکار و استانداران | Infrastructure, urban growth, auto-siting & governors | P01, P12, P22, P24, P26, P28 | SPEC@P01, SCHEMA@P12, API@P12, ST@P12, TICK@P12, CMD@P12, AI@P24 | packages/sim-core/src/systems/infrastructure/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A20) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A20,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H20=0,0,I20/H20)

IND | صنعت و زنجیره‌های تولید | Industry & production chains | P01, P11, P24, P26, P28 | SPEC@P01, SCHEMA@P11, API@P11, ST@P11, TICK@P11, CMD@P11, AI@P24 | packages/sim-core/src/systems/industry/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A21) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A21,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H21=0,0,I21/H21)

TEC | فناوری و پژوهش | Technology, research & education | P01, P19, P24, P26, P28 | SPEC@P01, SCHEMA@P19, API@P19, ST@P19, TICK@P19, CMD@P19, AI@P24 | packages/sim-core/src/systems/technology/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A22) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A22,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H22=0,0,I22/H22)

LOG | لجستیک، حمل‌ونقل، آبراه‌ها و گلوگاه‌ها | Logistics, transport, waterways & chokepoints | P01, P12, P21, P24, P26, P28 | SPEC@P01, SCHEMA@P12, API@P12, ST@P12, TICK@P12, CMD@P12, AI@P24 | packages/sim-core/src/systems/logistics/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A23) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A23,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H23=0,0,I23/H23)

ECO | اقتصاد کلان، بودجه، مالیات، بدهی و تورم | Macroeconomy, budget, tax, debt & inflation | P01, P13, P24, P26, P28 | SPEC@P01, SCHEMA@P13, API@P13, ST@P13, TICK@P13, CMD@P13, AI@P24 | packages/sim-core/src/systems/macro/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A24) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A24,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H24=0,0,I24/H24)

FIN | پول، بانک مرکزی، ارز و نظام مالی | Currency, central bank, FX & financial system | P01, P14, P24, P26, P28 | SPEC@P01, SCHEMA@P14, API@P14, ST@P14, TICK@P14, CMD@P14, AI@P24 | packages/sim-core/src/systems/finance/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A25) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A25,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H25=0,0,I25/H25)

MKT | بازارها، قیمت‌گذاری و درستی نمودار | Markets, price formation & chart integrity | P01, P15, P24, P26, P28 | SPEC@P01, SCHEMA@P15, API@P15, ST@P15, TICK@P15 | packages/sim-core/src/systems/markets/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A26) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A26,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H26=0,0,I26/H26)

TRD | مذاکره‌ی دوجانبه و قراردادهای تجاری | Bilateral trade negotiation & contracts | P01, P15, P24, P26, P28 | SPEC@P01, SCHEMA@P15, API@P15, ST@P15, TICK@P15, CMD@P15, AI@P24 | packages/sim-core/src/systems/trade/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A27) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A27,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H27=0,0,I27/H27)

GOV | شکل حکومت و قانون اساسی | Government forms & constitutions | P01, P16, P24, P26, P28 | SPEC@P01, SCHEMA@P16, API@P16, ST@P16, TICK@P16, CMD@P16, AI@P24 | packages/sim-core/src/systems/government/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A28) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A28,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H28=0,0,I28/H28)

POL | قانون‌گذاری، مشروعیت، ناآرامی و تغییر رژیم | Law, policy implementation, legitimacy, unrest & regime change | P01, P17, P24, P26, P28 | SPEC@P01, SCHEMA@P17, API@P17, ST@P17, TICK@P17, CMD@P17, AI@P24 | packages/sim-core/src/systems/policy/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A29) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A29,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H29=0,0,I29/H29)

ELE | احزاب، انتخابات، مجلس و کابینه | Parties, elections, parliament & cabinet | P01, P16, P24, P26, P28 | SPEC@P01, SCHEMA@P16, API@P16, ST@P16, TICK@P16, CMD@P16, AI@P24 | packages/sim-core/src/systems/politics/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A30) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A30,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H30=0,0,I30/H30)

DIP | دیپلماسی، معاهدات، اعتبار، بحران و بازدارندگی | Diplomacy, treaties, credibility, crises & deterrence | P01, P18, P24, P26, P28 | SPEC@P01, SCHEMA@P18, API@P18, ST@P18, TICK@P18, CMD@P18, AI@P24 | packages/sim-core/src/systems/diplomacy/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A31) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A31,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H31=0,0,I31/H31)

ORG | سازمان‌های بین‌المللی | International organizations | P01, P18, P24, P26, P28 | SPEC@P01, SCHEMA@P18, API@P18, ST@P18, TICK@P18, CMD@P18, AI@P24 | packages/sim-core/src/systems/organizations/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A32) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A32,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H32=0,0,I32/H32)

MIL | ساختار نظامی، نیروی انسانی، تجهیزات، دکترین و فرماندهان | Military structure, manpower, equipment, doctrine & commanders | P01, P20, P24, P26, P28 | SPEC@P01, SCHEMA@P20, API@P20, ST@P20, TICK@P20, CMD@P20, AI@P24 | packages/sim-core/src/systems/military/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A33) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A33,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H33=0,0,I33/H33)

WAR | جنگ دوبعدی، عملیات، اشغال و صلح | 2D warfare, campaigns, occupation & peace | P01, P21, P24, P26, P28 | SPEC@P01, SCHEMA@P21, API@P21, ST@P21, TICK@P21, CMD@P21, AI@P24 | packages/sim-core/src/systems/war/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A34) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A34,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H34=0,0,I34/H34)

AIC | هوش مصنوعی مستقل کشورها | Autonomous country AI, memory & coordination | P01, P04, P24, P26, P28 | SPEC@P01, SCHEMA@P04, API@P04, TICK@P24, ST@P24 | packages/sim-core/src/ai/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A35) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A35,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H35=0,0,I35/H35)

KNW | اطلاعات، دانسته‌ها و اطلاعات‌رسانی | Information, intelligence & player knowledge | P01, P04, P24, P26, P28 | SPEC@P01, SCHEMA@P04, API@P04, TICK@P24, ST@P24 | packages/sim-core/src/knowledge/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A36) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A36,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H36=0,0,I36/H36)

EVT | موتور رویداد، خبر و آرشیو تاریخ جهان | Causal event engine, news & world archive | P01, P04, P25, P26, P28 | SPEC@P01, SCHEMA@P04, API@P04, TICK@P25, ST@P25 | packages/sim-core/src/events/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A37) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A37,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H37=0,0,I37/H37)

GAM | حلقه‌ی بازی، پیروزی و شکست | Game loop, victory & defeat | P01, P25, P26 | SPEC@P01, SCHEMA@P25, TICK@P25, API@P25, CMD@P25, ST@P25 | packages/sim-core/src/systems/game/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A38) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A38,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H38=0,0,I38/H38)

UIX | رابط کاربری، نقشه‌ی تعاملی، نمودار و دسترس‌پذیری | UI, map interaction, charts & accessibility | P01, P02, P05, P26, P28 | SPEC@P01, API@P05, ST@P26 | packages/ui/, packages/render-map/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A39) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A39,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H39=0,0,I39/H39)

BAL | توازن و اعتبارسنجی بلندمدت | Balance & long-run validation | P01, P30 | SPEC@P01, ST@P30 | packages/tools/sim-lab/balance/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A40) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A40,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H40=0,0,I40/H40)

INT | یکپارچه‌سازی میان‌سیستمی و مستندسازی | Cross-system integration & documentation | P01, P29 | SPEC@P01, ST@P29 | tests/integration/, docs/ | Authored | =COUNTIF('02_WBS_MASTER'!$E$2:$E$8000,A41) | =COUNTIFS('02_WBS_MASTER'!$E$2:$E$8000,A41,'02_WBS_MASTER'!$AK$2:$AK$8000,1) | =IF(H41=0,0,I41/H41)
