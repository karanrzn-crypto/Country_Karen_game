// ─── دیتاست‌های v0.2 (WBS: GEO/CTR/TEC/LAW/ORG/LOG/IND/URB/SCN) ──────────
import type { Organization, Province, CommodityKey } from "./types";
import { COUNTRY_ROWS } from "./data";
import { CENTROIDS } from "./centroids.generated";

// ─── GEO-003: رستِر اقلیم استان — طبقه‌بندی خالصِ عرض‌جغرافیایی ───
// تقریب کوپن‌گونه با تقارن نیمکره‌ای (مدل دما):
// حاره‌ای |لات| < ۲۳٫۵° (مدار رأس‌السرطان/جدی) · معتدل ۲۳٫۵–۴۵° · قاره‌ای ۴۵–۶۰° · قطبی ≥ ۶۰°
// خشکی (مدل رطوبت) در buildProvinces از terrain استان می‌آید: بیابان → خشک.
// ساده‌سازی آگاهانه: جریان‌های اقیانوسی (مثل گلف‌استریم) مدل نمی‌شوند؛ مستند در docs/geo-province-raster.md.
export function provinceZone(lat: number): Province["climate"] {
  const a = Math.abs(lat);
  if (a >= 60) return "polar";
  if (a >= 45) return "continental";
  if (a >= 23.5) return "temperate";
  return "tropical";
}

// ─── استان‌ها و شهرهای اصلی کشورهای بزرگ (GEO: لایهٔ استان/شهر) ───
// [id, نام استان, شهر مرکزی, lon, lat, پوشش، جمعیت(م)، سهم تولید, زیرساخت, زمین‌کشاورزی, منبع]
type ProvRow = [string, string, string, number, number, Province["terrain"], number, number, number, number, CommodityKey | ""];
const PROV_ROWS: Record<string, ProvRow[]> = {
  IRN: [
    ["THR","تهران","تهران",51.39,35.69,"mountain",15.6,0.32,74,0.03,""],
    ["ESF","اصفهان","اصفهان",51.67,32.65,"desert",5.6,0.09,62,0.06,""],
    ["KHZ","خوزستان","اهواز",48.68,31.32,"plain",4.9,0.08,55,0.14,"oil"],
    ["KRA","کرمان","کرمان",57.08,30.29,"desert",3.2,0.04,52,0.07,"ore"],
    ["RZH","خراسان رضوی","مشهد",59.61,36.30,"mountain",8.0,0.08,64,0.12,""],
    ["AZW","آذربایجان غربی","ارومیه",45.08,37.55,"mountain",3.5,0.04,58,0.16,""],
    ["FAR","فارس","شیراز",52.53,29.59,"mountain",4.9,0.06,60,0.10,""],
    ["GIL","گیلان","رشت",49.58,37.28,"plain",2.5,0.03,63,0.20,""],
    ["MZA","مازندران","ساری",53.06,36.56,"forest",3.3,0.05,65,0.18,""],
    ["QOM","قم","قم",50.88,34.64,"desert",1.3,0.02,58,0.02,""],
    ["YZD","یزد","یزد",54.37,31.90,"desert",1.2,0.02,57,0.04,""],
    ["SBL","سیستان و بلوچستان","زاهدان",60.86,29.50,"desert",2.7,0.02,38,0.09,"gas"],
  ],
  USA: [
    ["CAL","کالیفرنیا","ساکرامنتو",-121.5,38.5,"coast",39,0.14,88,0.05,""],
    ["TEX","تگزاس","آستین",-99.0,31.0,"plain",30,0.09,84,0.10,"oil"],
    ["NY","نیویورک","آلبانی",-75.5,43.0,"forest",19.5,0.08,90,0.03,""],
    ["FLA","فلوریدا","تالاهاسی",-81.5,28.5,"coast",22.5,0.05,82,0.05,""],
    ["ILL","ایلینوی","اسپرینگفیلد",-89.5,40.0,"plain",12.6,0.04,83,0.12,""],
    ["PEN","پنسیلوانیا","هریسبرگ",-77.5,40.5,"mountain",13.0,0.04,82,0.07,""],
    ["OHI","اوهایو","کلمبوس",-82.5,40.2,"plain",11.8,0.035,80,0.12,""],
    ["WAS","واشینگتن","المپیا",-120.5,47.3,"mountain",7.8,0.03,85,0.04,""],
    ["GEO","جورجیا","آتلانتا",-83.5,32.8,"plain",10.7,0.035,80,0.09,""],
    ["COL","کلرادو","دنور",-105.5,39.0,"mountain",5.8,0.025,84,0.05,""],
    ["ALA","آلاسکا","جونو",-150,61,"mountain",0.73,0.008,60,0.01,"oil"],
    ["NDT","داکوتای شمالی","بیسمارک",-100.5,47,"plain",0.78,0.006,68,0.18,"oil"],
  ],
  CHN: [
    ["GUA","گوانگ‌دونگ","گوانگژو",113.3,23.1,"coast",127,0.11,78,0.05,"tech"],
    ["JIA","جیانگ‌سو","نانجینگ",119.5,33.0,"plain",85,0.10,76,0.12,""],
    ["SHA","شاندونگ","جینان",118.0,36.4,"plain",101,0.07,72,0.14,"food"],
    ["ZHE","ججیانگ","هانگژو",120.2,29.2,"coast",65,0.065,77,0.05,""],
    ["HEN","هنان","ژنگژو",113.6,34.0,"plain",99,0.045,64,0.18,""],
    ["SIC","سیچوان","چنگدو",104.0,30.0,"mountain",84,0.045,66,0.09,""],
    ["HUB","هوبئی","ووهان",112.3,30.6,"plain",58,0.045,70,0.12,""],
    ["FUJ","فوجیان","فوجو",118.3,26.0,"coast",41,0.04,73,0.06,""],
    ["SHX","شانشی","تای‌یوان",112.5,37.9,"mountain",35,0.025,60,0.08,"ore"],
    ["XIN","سین‌کیانگ","اورومچی",87.6,43.8,"desert",26,0.02,52,0.06,"gas"],
    ["HEI","هئی‌لونگ‌جیانگ","هاربین",126.6,45.8,"forest",31,0.02,60,0.14,"oil"],
    ["NEI","مغولستان داخلی","هوهوت",111.7,40.8,"desert",24,0.025,58,0.08,"ore"],
  ],
  RUS: [
    ["MOW","مسکو","مسکو",37.6,55.75,"plain",21,0.20,80,0.02,""],
    ["SPE","سن‌پترزبورگ","سن‌پترزبورگ",30.3,59.9,"forest",6,0.06,78,0.03,""],
    ["TYU","تیومن (خانتی-مانسی)","خانتی-مانسییک",73.0,61.0,"forest",3.7,0.07,62,0.01,"oil"],
    ["SAK","ساختالین","یوزنو-ساختالینsk",142.7,46.9,"forest",0.5,0.008,55,0.02,"oil"],
    ["TAU","تاتارستان","قازان",50.0,55.8,"plain",4,0.035,70,0.12,"oil"],
    ["KRA","کراسنویارسک","کراسنویارسک",92.9,56.0,"mountain",2.9,0.02,55,0.04,"ore"],
    ["ROS","روستوف","رستوف-نا-دونو",39.7,47.2,"plain",4.2,0.025,64,0.16,"food"],
    ["BEL","بلگورود","بلگورود",36.6,50.6,"plain",1.5,0.008,62,0.20,""],
    ["PRI","پریمورسکی (ولادی‌وستوک)","ولادی‌وستوک",131.9,43.1,"coast",1.8,0.012,58,0.03,""],
    ["MUR","مورمانسک","مورمانسک",33.1,68.9,"mountain",0.7,0.008,50,0.01,"ore"],
  ],
  DEU: [
    ["BAV","بایرن","مونیخ",11.5,48.1,"mountain",13.1,0.18,88,0.08,""],
    ["NRW","نوردراین-وستفالن","دوسلدورف",7.3,51.3,"plain",17.9,0.21,86,0.09,""],
    ["BAD","بادن-وورتمبرگ","اشتوتگارت",9.2,48.7,"mountain",11.1,0.15,88,0.07,"tech"],
    ["LOW","نیدرزاکسن","هانوفر",9.8,52.6,"plain",8.0,0.075,82,0.16,""],
    ["HES","هسن","ویسبادن",8.7,50.4,"mountain",6.3,0.085,86,0.05,""],
    ["BER","برلین","برلین",13.4,52.5,"plain",3.8,0.045,84,0.01,""],
    ["HAM","هامبورگ","هامبورگ",10.0,53.6,"coast",1.9,0.04,86,0.02,""],
    ["SAX","زاکسن","درسدن",13.7,51.0,"mountain",4.1,0.04,78,0.06,""],
  ],
  TUR: [
    ["IST","استانبول","استانبول",28.98,41.01,"coast",15.8,0.31,74,0.03,""],
    ["ANK","آنکارا","آنکارا",32.85,39.93,"mountain",5.8,0.09,70,0.06,""],
    ["IZM","ایزمیر","ایزمیر",27.14,38.42,"coast",4.5,0.08,68,0.15,"food"],
    ["ANT","آنتیالیا","آنتیالیا",30.71,36.90,"coast",2.6,0.05,70,0.12,""],
    ["ADN","آدانا","آدانا",35.32,37.00,"plain",2.3,0.04,62,0.18,"food"],
    ["KON","قونیه","قونیه",32.48,37.87,"plain",2.3,0.03,60,0.20,"food"],
    ["GAN","گانگازی (غربی)","شانلی‌اورفه",38.79,37.17,"desert",2.1,0.025,52,0.22,""],
    ["TRB","طرابزون","طرابزون",39.72,41.00,"mountain",1.1,0.015,58,0.08,""],
  ],
  IND: [
    ["MAH","مهاراشترا","بمبئی",75.7,19.1,"mountain",126,0.13,66,0.10,""],
    ["UPR","اوتار پرادش","لاکنو",80.9,26.8,"plain",241,0.08,56,0.22,"food"],
    ["TND","تامیل‌نادو","چنای",78.4,11.1,"coast",77,0.08,68,0.10,""],
    ["GUJ","گجرات","گانگینگر",71.6,22.3,"coast",71,0.085,66,0.09,""],
    ["KAR","کارناتاکا","بنگلور",76.2,15.3,"mountain",68,0.08,68,0.09,"tech"],
    ["RAJ","راجستان","جایپور",73.8,26.6,"desert",81,0.05,54,0.08,""],
    ["WBG","بنگال غربی","کلکته",87.9,22.6,"plain",99,0.06,60,0.15,"food"],
    ["MPD","مادیا پرادش","بوپال",78.3,23.5,"mountain",87,0.045,54,0.18,"food"],
    ["PJB","پنجاب","چندیگر",75.3,31.1,"plain",31,0.035,64,0.24,"food"],
    ["BIH","بیهار","پاتنا",85.1,25.6,"plain",127,0.03,48,0.20,""],
  ],
  GBR: [
    ["GLA","لندن بزرگ","لندن",-0.13,51.51,"plain",9.0,0.25,92,0.01,""],
    ["SCE","اسکاتلند","ادینبرو",-3.2,55.95,"mountain",5.5,0.08,84,0.06,""],
    ["NWG","شمال‌غرب (منچستر)","منچستر",-2.24,53.48,"plain",7.4,0.10,86,0.04,""],
    ["SEE","جنوب‌شرق (کانتربری)","کانتربری",1.08,51.28,"plain",9.3,0.15,88,0.08,""],
    ["WAL","ولز","کاردیف",-3.18,51.48,"mountain",3.2,0.04,80,0.12,""],
    ["NEE","شمال‌شرق (نیوکاسل)","نیوکاسل",-1.61,54.98,"coast",2.7,0.04,82,0.05,""],
  ],
  FRA: [
    ["IDF","ایل-دو-فرانس","پاریس",2.35,48.86,"plain",12.3,0.31,90,0.02,""],
    ["PAC","پروانس-آلپ-کوت دازور","مارسئی",5.37,43.30,"coast",5.1,0.07,84,0.05,""],
    ["ARA","اورن-رون-آلپ","لیون",4.84,45.76,"mountain",8.7,0.12,86,0.06,""],
    ["OCC","اکسیتانی","تولوز",1.44,43.60,"plain",6.0,0.08,82,0.10,"food"],
    ["HDF","او-دو-فرانس","لیل",3.06,50.63,"plain",6.0,0.07,82,0.09,""],
    ["BRE","برتانی","رن",-1.68,48.11,"coast",3.4,0.045,82,0.12,"food"],
  ],
  JPN: [
    ["TOK","توکیو","توکیو",139.7,35.68,"coast",14.0,0.20,95,0.01,""],
    ["KAN","کاناگاوا (یوکوهاما)","یوکوهاما",139.6,35.4,"coast",9.2,0.095,93,0.02,""],
    ["AIC","آیچی (ناگویا)","ناگویا",136.9,35.2,"plain",7.5,0.085,90,0.03,""],
    ["OSA","اوساکا","اوساکا",135.5,34.7,"plain",8.8,0.085,92,0.02,""],
    ["HOK","هوکایدو","ساپورو",141.35,43.06,"mountain",5.2,0.045,82,0.12,"food"],
    ["FUK","فوکوئوکا","فوکوئوکا",130.4,33.6,"coast",5.1,0.04,84,0.06,""],
  ],
  BRA: [
    ["SP","سائوپائولو","سائوپائولو",-46.63,-23.55,"plain",46.3,0.32,74,0.06,""],
    ["RJ","ریو دو ژانیرو","ریو",-43.2,-22.9,"coast",17.4,0.10,72,0.03,"oil"],
    ["MG","میناس ژرایس","بیلو هوریزونته",-43.93,-19.92,"mountain",21.4,0.09,66,0.08,"ore"],
    ["BA","باهیا","سالوادور",-38.5,-12.97,"coast",15.1,0.06,62,0.12,"oil"],
    ["RS","ریوگرانده دو سول","پورتو آلگره",-51.2,-30.03,"plain",11.4,0.06,68,0.20,"food"],
    ["PR","پارانا","کوریتیبا",-49.3,-25.43,"plain",11.6,0.06,68,0.18,"food"],
    ["AM","آمازوناس","مانائوس",-60.0,-3.1,"forest",4.3,0.02,48,0.03,""],
  ],
  SAU: [
    ["RIY","ریاض","ریاض",46.7,24.7,"desert",8.4,0.35,72,0.01,""],
    ["MAK","مکه (جده)","جده",39.2,21.5,"coast",9.0,0.20,68,0.01,""],
    ["ESH","شرقی (دمام)","دمام",50.1,26.4,"desert",5.7,0.35,70,0.01,"oil"],
    ["ASI","عسیل (نجران)","نجران",44.1,17.5,"desert",1.5,0.02,48,0.02,""],
    ["TAB","تبوک","تبوک",36.6,28.4,"desert",0.9,0.02,50,0.02,""],
  ],
  UKR: [
    ["KIV","کی‌یف","کی‌یف",30.52,50.45,"plain",3.2,0.18,60,0.08,""],
    ["KHA","خارکوف","خارکوف",36.23,49.99,"plain",2.6,0.11,52,0.16,""],
    ["ODE","اودسا","اودسا",30.73,46.48,"coast",2.3,0.10,58,0.14,"food"],
    ["DNV","دنیپروپتروفسک","دنیپرو",35.0,48.45,"plain",3.1,0.14,54,0.18,"ore"],
    ["LVI","لویو","لویو",24.03,49.84,"mountain",2.5,0.07,60,0.12,""],
    ["DON","دونتسک","دونتسک",37.8,48.0,"plain",4.1,0.12,38,0.16,"ore"],
  ],
  POL: [
    ["MZK","مازوویه (ورشو)","ورشو",21.0,52.23,"plain",5.4,0.23,78,0.07,""],
    ["SLA","سیلزی (کاتوویتسه)","کاتوویتسه",19.0,50.26,"mountain",4.5,0.15,74,0.05,"ore"],
    ["GDN","پومرانی (گدانسک)","گدانسک",18.6,54.35,"coast",2.3,0.08,76,0.10,""],
    ["WRO","سفلی سیلزی (وروتسواف)","وروتسواف",17.03,51.11,"plain",2.9,0.10,76,0.10,""],
    ["POZ","لهستان بزرگ (پوزنان)","پوزنان",16.93,52.41,"plain",3.5,0.10,76,0.14,"food"],
  ],
  EGY: [
    ["CAI","قاهره","قاهره",31.24,30.04,"desert",10.1,0.42,60,0.02,""],
    ["ALX","اسکندریه","اسکندریه",29.92,31.20,"coast",5.6,0.20,62,0.04,""],
    ["GIZ","جیزه","جیزه",31.19,29.94,"desert",4.4,0.10,52,0.03,""],
    ["SHR","شرقیه (زقازیق)","زقازیق",31.50,30.59,"plain",7.6,0.09,50,0.16,"food"],
    ["ASW","اسوان","اسوان",32.90,24.09,"desert",1.6,0.03,46,0.03,""],
  ],
  PAK: [
    ["PUN","پنجاب (لاهور)","لاهور",74.35,31.55,"plain",110,0.55,56,0.20,"food"],
    ["SND","سند (کراچی)","کراچی",67.0,24.86,"desert",48,0.30,58,0.08,""],
    ["KP","خیبر پختونخوا (پیشاور)","پیشاور",71.55,34.01,"mountain",36,0.10,46,0.08,""],
    ["BAL","بلوچستان (کویته)","کویته",66.97,30.18,"desert",14,0.05,38,0.05,"gas"],
  ],
  TWN: [["TPE","تایپئی","تایپئی",121.56,25.03,"coast",7.0,0.45,90,0.02,"tech"],["KAO","کاوسیونگ","کاوسیونگ",120.31,22.62,"coast",5.0,0.25,84,0.04,""],["TXG","تایچونگ","تایچونگ",120.67,24.15,"plain",4.5,0.20,84,0.05,""]],
  KOR: [["SEO","سئول","سئول",126.98,37.57,"coast",25.5,0.45,92,0.01,"tech"],["BUS","بوسان","بوسان",129.08,35.18,"coast",6.7,0.12,86,0.03,""],["DAE","دئگو","دئگو",128.6,35.87,"mountain",5.1,0.09,84,0.04,""]],
  ITA: [["LAZ","لاتزیو (رم)","رم",12.50,41.90,"mountain",5.9,0.13,84,0.04,""],["LOM","لومباردی (میلان)","میلان",9.19,45.46,"plain",10.1,0.22,88,0.06,""],["CAM","کامپانیا (ناپل)","ناپل",14.25,40.84,"coast",5.8,0.07,74,0.06,""],["VEN","ونتو (ونیز)","ونیز",12.33,45.44,"plain",4.9,0.09,82,0.08,""],["SIC","سیسیل","پالرمو",13.36,38.12,"coast",5.0,0.05,70,0.08,""]],
  ESP: [["MAD","مادرید","مادرید",-3.70,40.42,"plain",6.7,0.20,86,0.03,""],["CAT","کاتالونیا (بارسلون)","بارسلون",2.17,41.39,"coast",7.8,0.19,86,0.04,""],["AND","اندلس (سویل)","سویل",-5.98,37.39,"plain",8.5,0.13,78,0.12,"food"],["BAS","باسک (بیلبائو)","بیلبائو",-2.93,43.26,"mountain",2.2,0.06,84,0.05,""]],
  CAN: [["ONT","انتاریو (تورنتو)","تورنتو",-79.38,43.65,"plain",14.9,0.38,86,0.06,""],["QUE","کبک (مونترال)","مونترال",-73.57,45.50,"plain",8.6,0.20,84,0.05,""],["ALB","آلبرتا (کالگاری)","کالگاری",-114.07,51.05,"mountain",4.5,0.16,80,0.08,"oil"],["BC","بریتیش کلمبیا (ونکوور)","ونکوور",-123.12,49.28,"mountain",5.2,0.14,84,0.04,""]],
  AUS: [["NSW","نیوساوت ولز (سیدنی)","سیدنی",151.21,-33.87,"coast",8.2,0.32,86,0.04,""],["VIC","ویکتوریا (ملبورن)","ملبورن",144.96,-37.81,"plain",6.7,0.24,86,0.05,""],["QLD","کویینزلند (بریسبین)","بریسبین",153.03,-27.47,"coast",5.3,0.14,80,0.05,""],["WA","استرالیای غربی (پرت)","پرت",115.86,-31.95,"desert",2.7,0.17,78,0.04,"ore"]],
  MEX: [["MXC","مکزیکوسیتی","مکزیکوسیتی",-99.13,19.43,"mountain",9.2,0.22,76,0.02,""],["JAL","خالیسکو (گوادالاخارا)","گوادالاخارا",-103.35,20.67,"mountain",8.4,0.10,70,0.06,""],["NLE","نووو لئون (مونتری)","مونتری",-100.32,25.67,"mountain",5.8,0.11,74,0.06,""],["VER","وراکروز","خالاپا",-96.13,19.54,"coast",7.4,0.05,62,0.12,"oil"]],
  IDN: [["JKR","جاکارتا","جاکارتا",106.85,-6.21,"coast",33,0.25,66,0.02,""],["EJA","جاوه شرقی","سورابایا",112.75,-7.25,"plain",41,0.15,58,0.14,"food"],["WJA","جاوه غربی","باندونگ",107.6,-6.91,"mountain",49,0.15,60,0.10,""],["SUM","سوماترای شمالی","مدان",98.67,3.59,"forest",15,0.08,56,0.10,"oil"],["KAL","کالیمانتان شرقی","ساماریندا",117.15,-0.5,"forest",4,0.06,54,0.04,"gas"]],
  NGA: [["LAG","لاگوس","لاگوس",3.38,6.52,"coast",16,0.20,60,0.03,""],["KNR","کانو","کانو",8.52,12.00,"plain",13,0.08,48,0.10,""],["RIV","ریورز (پورت هارکورت)","پورت هارکورت",7.05,4.82,"forest",7,0.12,52,0.06,"oil"],["ABJ","آبوجا (FCT)","آبوجا",7.49,9.06,"plain",4,0.08,58,0.03,""]],
  ZAF: [["GAU","گائوتنگ (ژوهانسبورگ)","ژوهانسبورگ",28.05,-26.20,"plain",15,0.35,74,0.03,""],["WCP","کیپ غربی (کیپ‌تاون)","کیپ‌تاون",18.42,-33.92,"coast",7.1,0.14,76,0.06,"food"],["KZN","کواازولو-ناتال (دوربان)","دوربان",31.02,-29.86,"coast",11.5,0.16,64,0.10,""],["MPU","مپومالانگا (نلپرویت)","نلپرویت",30.97,-25.48,"mountain",4.7,0.08,60,0.06,"ore"]],
  ARG: [["BUE","بوئنوس آیرس","بوئنوس آیرس",-58.38,-34.60,"plain",17.5,0.45,78,0.08,""],["COR","کوردوبا","کوردوبا",-64.18,-31.42,"plain",3.9,0.08,70,0.16,"food"],["SFE","سانتافه","سانتافه",-60.70,-31.63,"plain",3.6,0.08,72,0.22,"food"],["CHU","چوبوت","راسون",-65.10,-43.30,"desert",0.6,0.03,56,0.08,"ore"]],
  KAZ: [["ALA","آلماتی","آلماتی",76.89,43.24,"mountain",2.3,0.22,70,0.05,""],["AST","آستانه","آستانه",71.43,51.13,"plain",1.4,0.15,68,0.08,""],["MAN","مانغیستائو (آقتائو)","آقتائو",51.2,43.65,"desert",0.7,0.12,58,0.01,"oil"],["ATR","آتیرائو","آتیرائو",51.92,47.10,"desert",0.7,0.10,56,0.02,"oil"]],
  VNM: [["HAN","هانوی","هانوی",105.83,21.03,"plain",8.6,0.20,64,0.14,"food"],["HCM","هوشی‌مین","هوشی‌مین",106.63,10.82,"plain",9.3,0.30,68,0.08,""],["DAN","دانانگ","دانانگ",108.22,16.07,"coast",3.7,0.10,62,0.10,""]],
  THA: [["BKK","بانکوک","بانکوک",100.50,13.75,"plain",10.7,0.35,74,0.06,""],["CHI","چیانگ‌مای","چیانگ‌مای",98.98,18.79,"mountain",1.8,0.05,62,0.10,""],["KOR","کورات (ناکون راتچاسیما)","ناکون راتچاسیما",102.10,14.97,"plain",4.7,0.06,58,0.18,"food"]],
  PRK: [["PYO","پیونگ‌یانگ","پیونگ‌یانگ",125.75,39.03,"plain",3.0,0.25,44,0.10,""],["HAM","هام‌گیونگ (چونگجین)","چونگجین",129.78,41.78,"mountain",2.4,0.12,38,0.08,"ore"]],
  ISR: [["TLV","تل‌آویو","تل‌آویو",34.78,32.08,"coast",4.2,0.50,88,0.02,""],["JLM","اورشلیم","اورشلیم",35.22,31.78,"mountain",1.3,0.12,80,0.01,""],["HAIFA","حیفا","حیفا",35.0,32.82,"coast",1.1,0.16,84,0.02,""]],
  ARE: [["AUH","ابوظبی","ابوظبی",54.37,24.45,"desert",3.5,0.55,86,0.01,"oil"],["DXB","دبی","دبی",55.27,25.20,"desert",3.6,0.35,90,0.01,""],["SHJ","شارجه","شارجه",55.42,25.35,"desert",1.4,0.05,74,0.01,""]],
  SAU2: [], // (حذفی — برای جلوگیری از کلید تکراری)
};

// ─── GEO-005: استان‌های رویه‌ای برای کشورهای فاقد دادهٔ دستی ───
// پیش‌تر فقط ۳۳ کشور استان داشتند؛ جنگ با هر کشور دیگر (مثل عراق) هیچ‌گاه جبهه نمی‌ساخت
// و «فتح سرزمین» ناممکن بود. اکنون هر ۱۷۳ کشور استان دارد: کشورهای PROV_ROWS با دادهٔ
// دستی (نام واقعی استان‌ها) و بقیه با تولید رویه‌ای از مرکز جغرافیایی (CENTROIDS) —
// نام‌گذاری جهت‌دار (مرکزی/شمالی/…) به‌جای نام‌های جعلی. ساده‌سازی آگاهانه، مستند در docs/.
const PROC_DIRS: [string, number, number][] = [
  // [جهت، جابه‌جایی lon، جابه‌جایی lat] — برحسب درجه
  ["مرکزی", 0, 0], ["شمالی", 0, 1], ["جنوبی", 0, -1], ["شرقی", 1, 0], ["غربی", -1, 0], ["شمال‌شرقی", 1, 1],
];
const RES_MAP: Record<string, CommodityKey> = { OIL: "oil", GAS: "gas", ORE: "ore", FOOD: "food", TECH: "tech", FIN: "gold" };

function proceduralProvinces(
  iso: string, nameFa: string, pop: number, gdpPcK: number, res: string[], rng: () => number,
): Province[] {
  const c = CENTROIDS[iso] ?? [0, 0];
  const n = pop >= 100 ? 6 : pop >= 30 ? 5 : pop >= 10 ? 4 : 3;
  const spread = Math.min(4, 0.7 + Math.sqrt(Math.max(pop, 1)) / 7); // کشور بزرگ‌تر = پراکندگی بیشتر
  const aLat = Math.abs(c[1]);
  const resKey = res.length ? RES_MAP[res[0]] : undefined;
  const weights: number[] = [];
  const provs: Province[] = [];
  for (let i = 0; i < n; i++) {
    const [dir, dx, dy] = PROC_DIRS[i];
    // پوشش زمین از عرض جغرافیایی + تصادف (بیابان‌های حاره‌ای/میان‌بند، کوهستان میان‌بند)
    const terrain: Province["terrain"] =
      aLat < 15 ? (rng() < 0.55 ? "forest" : "plain")
        : aLat < 33 ? (rng() < 0.4 ? "desert" : rng() < 0.5 ? "plain" : "mountain")
          : (rng() < 0.35 ? "mountain" : "plain");
    const farmland = terrain === "desert" ? 0.02 + rng() * 0.04 : aLat < 23.5 ? 0.08 + rng() * 0.1 : 0.06 + rng() * 0.12;
    const w = (i === 0 ? 1.7 : 0.8 + rng() * 0.5); // استان مرکزی پرجمعیت‌تر
    weights.push(w);
    provs.push({
      id: `${iso}-P${i}`, name: `${nameFa} (${dir})`, iso,
      city: `${nameFa} ${dir === "مرکزی" ? "— مرکز" : dir}`,
      lon: +(c[0] + dx * spread).toFixed(2), lat: +(c[1] + dy * spread).toFixed(2),
      terrain,
      climate: terrain === "desert" ? "arid" : provinceZone(c[1] + dy * spread),
      pop: 0, gdpShare: 0, // در پاس بعد از نرمال‌سازی
      infra: Math.round(Math.min(88, Math.max(30, 34 + gdpPcK * 0.85 + rng() * 12))),
      farmland: +farmland.toFixed(3), unrest: 0, insurgency: 0,
      govComp: 40 + Math.floor(rng() * 45),
      resKey: i === 1 && resKey ? resKey : undefined, occupiedBy: undefined,
    });
  }
  const wSum = weights.reduce((a, b) => a + b, 0);
  provs.forEach((p, i) => {
    const share = weights[i] / wSum;
    p.pop = +(pop * share).toFixed(2);
    p.gdpShare = +share.toFixed(4);
  });
  return provs;
}

export function buildProvinces(rng: () => number = Math.random): Record<string, Province[]> {
  const out: Record<string, Province[]> = {};
  for (const iso in PROV_ROWS) {
    if (!PROV_ROWS[iso].length) continue;
    out[iso] = PROV_ROWS[iso].map(r => ({
      id: `${iso}-${r[0]}`, name: r[1], iso, city: r[2], lon: r[3], lat: r[4], terrain: r[5],
      // GEO-003: رستِر اقلیم استان — دما از عرض جغرافیایی + خشکی از terrain (بیابان → خشک)
      climate: r[5] === "desert" ? "arid" : provinceZone(r[4]),
      pop: r[6], gdpShare: r[7], infra: r[8], farmland: r[9], unrest: 0, insurgency: 0, govComp: 40 + Math.floor(rng() * 45),
      resKey: r[10] || undefined, occupiedBy: undefined,
    }));
    // نرمال‌سازی سهم تولید استان‌ها به جمع ۱ (SCN-004: قاعدهٔ province-share-sum)
    const sum = out[iso].reduce((a, p) => a + p.gdpShare, 0);
    if (sum > 0) for (const p of out[iso]) p.gdpShare = p.gdpShare / sum;
  }
  // GEO-005: استان رویه‌ای برای هر کشورِ فاقد دادهٔ دستی — تا «فتح» برای همه ممکن باشد
  for (const row of COUNTRY_ROWS) {
    // قالب Row: [iso3, iso2, نام, منطقه, جمعیت, سرانه, رشد, حکومت, ارتش, منابع]
    const [iso, , nameFa, , pop, gdpPcK, , , , res] = row;
    if (!out[iso]) out[iso] = proceduralProvinces(iso, nameFa, pop, gdpPcK, res, rng);
  }
  return out;
}

// ─── درخت فناوری (TEC): ۶ دامنه × ۸ سطح ───
export const TECH_DOMAINS: { id: string; name: string }[] = [
  { id: "agr", name: "کشاورزی" }, { id: "ind", name: "صنعت" }, { id: "mil", name: "نظامی" },
  { id: "inf", name: "اطلاعات" }, { id: "nrg", name: "انرژی" }, { id: "med", name: "پزشکی" },
];
export const TECH_NAMES: Record<string, string[]> = {
  agr: ["کشت سنتی", "اصلاح بذر", "کشاورزی مکانیزه", "آبیاری قطره‌ای", "کشاورزی دقیق (پهپاد)", "بیوتکنولوژی", "گلخانه‌های هوشمند", "تکثیر سلولی گوشت"],
  ind: ["صنعت دستی", "مونتاژ", "خط تولید پیشرفته", "رباتیک صنعتی", "چاپ سه‌بعدی فلز", "اتوماسیون کامل", "کارخانهٔ هوشمند", "تولید نانومقیاس"],
  mil: ["پیاده‌نظام", "زرهی مدرن", "پهپاد شناسایی", "جنگ الکترونیک", "موشک‌های هدایت‌شونده", "دفاع پدافند هوایی", "هیبرید سایبری-نظامی", "سلاح انرژی جهت‌دار"],
  inf: ["تلفن ثابت", "اینترنت عمومی", "پهنای‌باند", "ابر و دادهٔ کلان", "هوش مصنوعی کاربردی", "شبکهٔ ۵G/6G", "محاسبات کوانتومی", "فرا-هوش"],
  nrg: ["ذغال و هیزم", "توربین گازی", "انرژی هسته‌ای نسل ۲", "خورشیدی/بادی ارزان", "ذخیره‌ساز باتری", "هسته‌ای نسل ۴", "همجوشی آزمایشی", "همجوشی تجاری"],
  med: ["بهداشت پایه", "واکسن‌سازی", "جراحی پیشرفته", "پزشکی از راه دور", "ژن‌درمانی", "داروهای شخصی‌سازی‌شده", "طول عمر مصنوعی", "پیشگیری مطلق"],
};

// ─── کاتالوگ سیاست‌ها (LAW) ───
export interface PolicyDef {
  id: string; name: string; cat: string;
  costPct: number; // ٪ تولید ماهانه
  eff: Partial<Record<"approval" | "stability" | "legitimacy" | "growth" | "inflation" | "unemp" | "birth" | "corruption" | "pollution" | "research", number>>;
  govt?: "democracy" | "authoritarian";
  desc: string;
}
export const POLICIES: PolicyDef[] = [
  { id: "subsidy_food", name: "یارانهٔ معیشتی غذا", cat: "رفاه", costPct: 0.35, eff: { approval: 5, stability: 2, inflation: -0.5 }, desc: "سبد کالای اساسی ارزان می‌شود؛ محبوبیت فوری." },
  { id: "min_wage", name: "دستمزد حداقلی تهاجمی", cat: "کار", costPct: 0.1, eff: { approval: 3, unemp: 1.2 }, desc: "درآمد کارگران بالا می‌رود اما اشتغال کوچک‌ها ضربه می‌خورد." },
  { id: "uhc", name: "بیمهٔ همگانی سلامت", cat: "رفاه", costPct: 0.6, eff: { approval: 6, legitimacy: 6, birth: 0.4 }, desc: "پوشش سلامت همگانی؛ مشروعیت نهادی می‌سازد." },
  { id: "free_edu", name: "آموزش عالی رایگان", cat: "رفاه", costPct: 0.5, eff: { legitimacy: 5, research: 8, birth: -0.2 }, desc: "نیروی کار آینده ماهرتر؛ اثر بلندمدت پژوهش." },
  { id: "flat_tax", name: "مالیات تک‌نرخی", cat: "مالیه", costPct: -0.4, eff: { approval: -3, growth: 0.4, corruption: -2 }, desc: "نظام مالیاتی ساده؛ بازتوزیع کمتر." },
  { id: "wealth_tax", name: "مالیات بر ثروت", cat: "مالیه", costPct: 0.5, eff: { approval: 4, growth: -0.3, corruption: -4 }, desc: "شکاف طبقاتی کمتر؛ سرمایهٔ بزرگ ناراضی." },
  { id: "anti_corr", name: "کمیسیون ضدفساد", cat: "حاکمیت", costPct: 0.2, eff: { legitimacy: 8, corruption: -10, growth: 0.3 }, desc: "شفافیت قراردادها و بودجه." },
  { id: "press_free", name: "آزادی مطبوعات", cat: "حاکمیت", costPct: 0.05, eff: { legitimacy: 6, approval: -1, corruption: -6 }, govt: "democracy", desc: "رسانهٔ آزاد فساد را کم می‌کند؛ حقیقت تلخ هم پخش می‌شود." },
  { id: "censor", name: "سانت رسانه‌ای", cat: "حاکمیت", costPct: 0.15, eff: { stability: 5, legitimacy: -8, approval: 2 }, govt: "authoritarian", desc: "آرامش ظاهری؛ مشروعیت بلندمدت فرسوده می‌شود." },
  { id: "nat_service", name: "خدمت وظیفهٔ عمومی", cat: "دفاع", costPct: 0.3, eff: { stability: 3, unemp: -0.8 }, desc: "جوانان به کار عمومی/نظامی می‌روند." },
  { id: "green_new", name: "انقلاب سبز", cat: "محیط‌زیست", costPct: 0.7, eff: { pollution: -8, research: 5, growth: 0.2 }, desc: "جهش تجدیدپذیرها و اشتغال سبز." },
  { id: "carbon_tax", name: "مالیات کربن", cat: "محیط‌زیست", costPct: -0.2, eff: { pollution: -6, approval: -2, growth: -0.2 }, desc: "آلوده‌گر پول می‌دهد؛ صنعت قدیمی معترض." },
  { id: "baby_boost", name: "بستهٔ فرزندآوری", cat: "جمعیت", costPct: 0.4, eff: { birth: 1.5, approval: 2 }, desc: "مهدکودک رایگان و وام ازدواج." },
  { id: "pension_up", name: "بازنشستگی سخاوتمندانه", cat: "جمعیت", costPct: 0.55, eff: { approval: 4, birth: -0.3 }, desc: "سالمندان راضی؛ فشار بودجهٔ بلندمدت." },
  { id: "tech_park", name: "پارک‌های فناوری", cat: "اقتصاد", costPct: 0.45, eff: { research: 12, growth: 0.5 }, desc: "خوشهٔ نوآوری و جذب مغزها." },
  { id: "import_sub", name: "جایگزینی واردات", cat: "اقتصاد", costPct: 0.3, eff: { growth: 0.3, inflation: 0.8, approval: 2 }, desc: "تولید داخلی حمایت می‌شود؛ کالا گران‌تر." },
  { id: "open_door", name: "درهای باز تجاری", cat: "اقتصاد", costPct: -0.3, eff: { growth: 0.7, unemp: 0.6 }, desc: "تعرفه‌ها پایین؛ رقابت و کارایی بالا." },
  { id: "sme_credit", name: "اعتبار خرد و SME", cat: "اقتصاد", costPct: 0.25, eff: { unemp: -1.4, growth: 0.3 }, desc: "وام ارزان کسب‌وکارهای کوچک." },
  { id: "housing", name: "ساخت انبوه مسکن", cat: "زیرساخت", costPct: 0.6, eff: { approval: 4, unemp: -1.0 }, desc: "دسترسی مسکن و اشتغال ساختمانی." },
  { id: "urban_rail", name: "قطار شهری بین‌استانی", cat: "زیرساخت", costPct: 0.5, eff: { growth: 0.4, pollution: -3 }, desc: "تحرک و لجستیک سریع‌تر." },
  { id: "e_visa", name: "ویزای الکترونیک باز", cat: "مهاجرت", costPct: -0.1, eff: { growth: 0.3, approval: -1 }, desc: "گردشگری و سرمایهٔ انسانی خارجی." },
  { id: "skill_visa", name: "ویزای استعداد", cat: "مهاجرت", costPct: 0.1, eff: { research: 8, unemp: 0.2 }, desc: "جذب متخصصان خارجی." },
  { id: "dig_gov", name: "دولت الکترونیک", cat: "حاکمیت", costPct: 0.3, eff: { corruption: -8, legitimacy: 5 }, desc: "خدمات بدون واسطه و رشوه." },
  { id: "state_cap", name: "سرمایه‌گذاری دولتی راهبردی", cat: "اقتصاد", costPct: 0.8, eff: { growth: 0.8, inflation: 0.5, corruption: 3 }, desc: "پروژه‌های بزرگ دولتی؛ ریسک فساد." },
];

// ─── گلوگاه‌های دریایی (LOG) ───
export interface Chokepoint { id: string; name: string; controller: string; lon: number; lat: number; oilShare: number; traffic: number; status: "open" | "disrupted" | "closed"; disruptor?: string; until?: number; adapt?: number; }
// دادهٔ مرجع فقط-خواندنی؛ حالت زنده در GameState.chokepoints نگه داشته می‌شود (ARC-006)
export const CHOKEPOINT_DEFS: Omit<Chokepoint, "status" | "disruptor" | "until" | "adapt">[] = [
  { id: "hormuz", name: "تنگهٔ هرمز", controller: "IRN", lon: 56.5, lat: 26.6, oilShare: 0.21, traffic: 0.13 },
  { id: "malacca", name: "تنگهٔ مالاکا", controller: "SGP", lon: 101.3, lat: 2.5, oilShare: 0.17, traffic: 0.16 },
  { id: "suez", name: "کانال سوئز", controller: "EGY", lon: 32.35, lat: 30.0, oilShare: 0.06, traffic: 0.10 },
  { id: "babel", name: "باب‌المندب", controller: "YEM", lon: 43.3, lat: 12.6, oilShare: 0.06, traffic: 0.08 },
  { id: "panama", name: "کانال پاناما", controller: "PAN", lon: -79.7, lat: 9.1, oilShare: 0.02, traffic: 0.05 },
  { id: "gibraltar", name: "تنگهٔ جبل‌الطارق", controller: "ESP", lon: -5.4, lat: 35.97, oilShare: 0.03, traffic: 0.06 },
  { id: "bosporus", name: "تنگهٔ بسفر", controller: "TUR", lon: 29.0, lat: 41.1, oilShare: 0.02, traffic: 0.03 },
  { id: "taiwanstrait", name: "تنگهٔ تایوان", controller: "TWN", lon: 119.5, lat: 24.5, oilShare: 0.05, traffic: 0.10 },
];
export function mkChokepoints(): Chokepoint[] {
  return CHOKEPOINT_DEFS.map(d => ({ ...d, status: "open" as const, until: 0, adapt: 0 }));
}
// سازگاری با کد قدیمی — فقط خواندنی؛ برای حالت زنده از s.chokepoints استفاده کنید
export const CHOKEPOINTS = mkChokepoints();

// ─── زنجیره‌های تولید (IND) ───
export const CHAINS: { id: string; name: string; input: CommodityKey | null; out: string; need: number }[] = [
  { id: "OIL_REF", name: "پالایش نفت", input: "oil", out: "سواخت و پتروشیمی", need: 1.0 },
  { id: "GAS_PRC", name: "فرآورش گاز", input: "gas", out: "LNG و برق", need: 1.0 },
  { id: "STEEL", name: "فولاد", input: "ore", out: "فولاد و آلیاژ", need: 0.9 },
  { id: "CHEM", name: "پتروشیمی", input: "oil", out: "مواد شیمیایی", need: 0.6 },
  { id: "FOOD_PROC", name: "صنایع غذایی", input: "food", out: "مواد غذایی فرآوری‌شده", need: 0.8 },
  { id: "ELEC", name: "نیروگاه و برق", input: "gas", out: "برق (در جدول tech هم اثر دارد)", need: 0.7 },
  { id: "DEF", name: "صنایع دفاعی", input: "ore", out: "تجهیزات نظامی", need: 0.5 },
  { id: "HI_TECH", name: "الکترونیک پیشرفته", input: "tech", out: "تراشه و سامانه", need: 1.2 },
];

// ─── سازمان‌های بین‌المللی (ORG) — اعضا: ۲۰۲۵ ───
export const ORG_DEFS: Organization[] = [
  { id: "UN", name: "United Nations", fa: "سازمان ملل متحد", members: [], permanent: ["USA", "GBR", "FRA", "RUS", "CHN"], voting: "veto", budget: 3.7, resolutions: [], kind: "un" },
  { id: "NATO", name: "NATO", fa: "پیمان آتلانتیک شمالی", members: ["USA", "CAN", "GBR", "FRA", "DEU", "ITA", "ESP", "POL", "TUR", "NLD", "BEL", "NOR", "DNK", "PRT", "GRC", "CZE", "HUN", "ROU", "BGR", "SVK", "SVN", "HRV", "ALB", "EST", "LVA", "LTU", "LUX", "ISL", "FIN", "SWE"], permanent: [], voting: "one", budget: 1.4, resolutions: [], kind: "military" },
  { id: "EU", name: "European Union", fa: "اتحادیهٔ اروپا", members: ["DEU", "FRA", "ITA", "ESP", "NLD", "BEL", "AUT", "SWE", "FIN", "DNK", "IRL", "POL", "CZE", "SVK", "HUN", "ROU", "BGR", "HRV", "SVN", "EST", "LVA", "LTU", "GRC", "CYP", "MLT", "LUX", "PRT"], permanent: [], voting: "weighted", budget: 5.2, resolutions: [], kind: "economic" },
  { id: "OPEC", name: "OPEC+", fa: "اوپک پلاس", members: ["SAU", "IRN", "IRQ", "KWT", "ARE", "VEN", "DZA", "LBY", "NGA", "AGO", "ECU", "GAB", "GNQ", "COG", "RUS", "KAZ", "AZE", "BRN", "OMN", "SDN", "SSD"], permanent: [], voting: "weighted", budget: 0.2, resolutions: [], kind: "economic" },
  { id: "BRICS", name: "BRICS+", fa: "بریکس پلاس", members: ["BRA", "RUS", "IND", "CHN", "ZAF", "IRN", "EGY", "ETH", "ARE", "SAU", "IDN"], permanent: [], voting: "one", budget: 0.1, resolutions: [], kind: "political" },
  { id: "SCO", name: "Shanghai Cooperation", fa: "سازمان همکاری شانگهای", members: ["CHN", "RUS", "IND", "PAK", "KAZ", "KGZ", "TJK", "UZB", "IRN", "BLR", "MNG"], permanent: [], voting: "one", budget: 0.05, resolutions: [], kind: "political" },
  { id: "GCC", name: "Gulf Cooperation", fa: "شورای همکاری خلیج فارس", members: ["SAU", "ARE", "KWT", "QAT", "BHR", "OMN"], permanent: [], voting: "one", budget: 0.05, resolutions: [], kind: "economic" },
  { id: "ASEAN", name: "ASEAN", fa: "آسه‌آن", members: ["IDN", "THA", "VNM", "MYS", "SGP", "PHL", "MMR", "KHM", "LAO", "BRN"], permanent: [], voting: "one", budget: 0.05, resolutions: [], kind: "economic" },
  { id: "AU", name: "African Union", fa: "اتحادیهٔ آفریقا", members: ["NGA", "ZAF", "EGY", "ETH", "DZA", "MAR", "KEN", "GHA", "AGO", "SDN", "TZA", "UGA", "CMR", "CIV", "SEN", "ZMB", "ZWE", "MOZ", "MDG", "NAM"], permanent: [], voting: "one", budget: 0.08, resolutions: [], kind: "political" },
  { id: "IMF", name: "IMF", fa: "صندوق بین‌المللی پول", members: [], permanent: [], voting: "weighted", budget: 12.0, resolutions: [], kind: "financial" },
  { id: "WTO", name: "WTO", fa: "سازمان تجارت جهانی", members: [], permanent: [], voting: "one", budget: 0.02, resolutions: [], kind: "economic" },
];

// ─── نام احزاب جهت‌گیری‌دار (ELE) ───
export const PARTY_TEMPLATES: { name: string; ideo: number }[] = [
  { name: "جنبش میهنی", ideo: 0.5 }, { name: "حزب عدالت‌خواه", ideo: -0.55 },
  { name: "جبههٔ اصلاحات", ideo: -0.2 }, { name: "ائتلاف محافظه‌کار", ideo: 0.75 },
  { name: "حزب سبزها", ideo: -0.7 }, { name: "لیبرال‌های میانه", ideo: 0.1 },
  { name: "کارگران متحد", ideo: -0.85 }, { name: "ملی‌گرایان نو", ideo: 0.9 },
];

// ─── فاجعه‌های طبیعی (ENV) ───
export const DISASTERS: { id: string; name: string; regions: string[]; dmg: number; cat: "flood" | "quake" | "drought" | "storm" | "wildfire" | "heat" }[] = [
  { id: "flood", name: "سیل وضیع", regions: ["AS", "SA"], dmg: 0.008, cat: "flood" },
  { id: "quake", name: "زمین‌لرزهٔ بزرگ", regions: ["AS", "ME", "SA"], dmg: 0.014, cat: "quake" },
  { id: "drought", name: "خشکسالی چندساله", regions: ["AF", "ME", "OC"], dmg: 0.010, cat: "drought" },
  { id: "storm", name: "توفان حارره‌ای", regions: ["NA", "SA", "AS"], dmg: 0.011, cat: "storm" },
  { id: "wildfire", name: "آتش‌سوزی جنگل‌ها", regions: ["NA", "OC", "EU"], dmg: 0.006, cat: "wildfire" },
  { id: "heat", name: "موج گرمای بی‌سابقه", regions: ["EU", "AS", "ME"], dmg: 0.005, cat: "heat" },
];

// ─── کشورهای محصور در خشکی (LOG-FE09) ───
export const LANDLOCKED = new Set(["AFG","ARM","AZE","BLR","BOL","BWA","BFA","BDI","CAF","TCD","CZE","ETH","HUN","KAZ","KGZ","LAO","LSO","MDA","MNG","NPL","NER","PRY","RWA","SVK","SSD","CHE","TJK","TGO","TKM","UGA","UZB","ZMB","ZWE","LUX","MKD","SRB","AUT","SKK","VAT","SMR"]);
export const LANDLOCK_FA = "دسترسی به دریا فقط از مسیر همسایه";

// ─── قواعد داده‌ای حالت‌های مرزی نقشه (GEO-011): برون‌بوم‌ها و جزیره‌های خاص ───
export const ENCLAVES: { iso: string; nameFa: string; surroundedBy: string[]; note: string }[] = [
  { iso: "VAT", nameFa: "واتیکان", surroundedBy: ["ITA"], note: "کاملاً درون ایتالیا" },
  { iso: "LSO", nameFa: "لسوتو", surroundedBy: ["ZAF"], note: "کاملاً درون آفریقای جنوبی" },
  { iso: "SMR", nameFa: "سان‌مارینو", surroundedBy: ["ITA"], note: "کاملاً درون ایتالیا" },
];
export const ISLAND_NATIONS = new Set(["ISL","JPN","PHL","IDN","LKA","MDV","MLT","CYP","BRB","FJI","MUS","NZL","CUB","HTI","DOM","JAM","TTO","BHS","KIR","TON","WSM","VUT","SLB","TLS","COM"]);
export const DIVIDED_ISLANDS: { nameFa: string; parts: string[]; note: string }[] = [
  { nameFa: "قبرس", parts: ["CYP", "CYP"], note: "جمهوری قبرس / شمال قبرس (به رسمیت‌شناخته‌نشده)" },
  { nameFa: "ایرلند", parts: ["IRL", "GBR"], note: "ایرلند / ایرلند شمالی" },
];
