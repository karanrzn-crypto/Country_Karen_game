// ─── ماژول سیستم‌ها (WBS: INT/ENV/TEC/EVT/AIF — ۳۴۳ وظیفه) ──────────────
import type { GameState, Country, Decision, Province } from "./types";
import { TECH_NAMES, DISASTERS } from "./data2";
import { clamp, gdpB } from "./economy";
import { power } from "./military";
import { nextRand } from "./rng";

const clampP = (v: number, a = 0, b = 100) => clamp(v, a, b);
const pick = <T,>(s: GameState, arr: T[]): T => arr[Math.floor(nextRand(s) * arr.length)];

// ─── اقلیم و بلایا (ENV-FE01..11) ───
export function envMonthly(s: GameState, c: Country): void {
  // گرمایش جهانی → تنش آبی و ریسک فاجعه (ENV-FE01/06)
  c.env.water = clampP(c.env.water + (s.tempAnomaly - 1.2) * 0.8 + (c.sectors.chains["ELEC"] > 60 ? 0.1 : 0) - (c.pol.policies["green_new"] ? 0.4 : 0));
  c.env.disasterExp = clampP(c.env.disasterExp + (s.tempAnomaly - 1.2) * 1.2);
  // آلودهٔ صنعتی و تجدیدپذیر (ENV-FE08/09)
  const industry = c.sectors.ind;
  c.env.pollution = clampP(c.env.pollution + industry * 12 * (c.tec.lv.nrg > 4 ? 0.5 : 1) - (c.env.renewable / 100) * 10 - 0.4 + (c.pol.policies["carbon_tax"] ? -1.2 : 0));
  c.env.renewable = clampP(c.env.renewable + (c.pol.policies["green_new"] ? 0.9 : 0.12) + c.tec.lv.nrg * 0.06 + Math.min(c.env.forest / 100, 0.5) * 0.1); // زیست‌توده (AGR-FE05)
  c.env.forest = clampP(c.env.forest + 0.03 - c.sectors.ind * 0.08 + (c.pol.policies["green_new"] ? 0.05 : 0));
  c.env.co2 = clamp(c.env.co2 + industry * 0.004 - c.env.renewable * 0.0003, 0.2, 30);
  // فاجعه‌های طبیعی (ENV-FE03/10)
  const risk = (0.012 + c.env.disasterExp / 2600 + (s.tempAnomaly - 1.1) * 0.02) * (c.region === "AS" ? 1.3 : 1);
  if (nextRand(s) < risk) {
    const cand = DISASTERS.filter(d => d.regions.includes(c.region));
    const d = cand.length ? pick(s, cand) : pick(s, DISASTERS);
    const gdp = gdpB(c);
    let dmg = gdp * d.dmg * (0.6 + c.env.disasterExp / 130);
    // آسیب‌پذیری استان‌ها (ENV-FE10): زیرساخت ضعیف = خسارت بیشتر
    const provs = s.provinces[c.iso3];
    let hitProv: Province | null = null;
    if (provs && provs.length) {
      hitProv = pick2(s, provs);
      hitProv.infra = clampP(hitProv.infra - 8);
      hitProv.unrest = clampP(hitProv.unrest + 6);
      dmg *= 1 + (60 - hitProv.infra) / 130;
    }
    c.treasury = Math.max(0, c.treasury - dmg * 0.5);
    c.stability = clampP(c.stability - 3);
    c.approval = clampP(c.approval - 2.5);
    // پاسخ و بازسازی (ENV-FE11): بودجهٔ حفاظت پیشین خسارت را کم می‌کند
    const relief = c.urb.maintenance > 60 ? 0.6 : 1;
    c.pop = Math.max(0.05, c.pop - dmg / gdp * c.pop * 0.0004 * relief);
    if (c.iso3 === s.playerIso || nextRand(s) < 0.08) {
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "env", text: `${c.name}: ${d.name}${hitProv ? ` در استان ${hitProv.name}` : ""} — خسارت ${Math.round(dmg * relief)} میلیارد دلاری.`, iso: c.iso3 });
      if (c.iso3 === s.playerIso) s.notifications.push({ id: s.nextId++, day: s.day, title: d.name, body: `خسارت ${Math.round(dmg * relief)} میلیارد دلار${hitProv ? `؛ استان ${hitProv.name}` : ""}.`, sev: "critical", read: false });
    }
    // زنجیرهٔ علّی (EVT-FE03): فاجعه → بی‌آبی/ناآرامی
    if (d.cat === "drought") s.chains.push({ id: "dr" + s.monthCount, steps: ["خشکسالی", "کاهش محصول", "گرانی غذا"], current: 0, iso: c.iso3 });
  }
}
function pick2<T>(s: GameState, arr: T[]): T { return arr[Math.floor(nextRand(s) * arr.length)]; }

// ─── CO2 جهانی و دما (ENV) ───
export function globalEnvMonthly(s: GameState): void {
  let emit = 0;
  for (const iso in s.countries) emit += s.countries[iso].env.co2 * s.countries[iso].pop;
  s.co2 = clamp(s.co2 + emit * 0.000012, 380, 900); // ppm
  s.tempAnomaly = clamp((s.co2 - 420) / 260 + 1.15, 1.0, 4.5);
}

// ─── فناوری و پژوهش (TEC-FE01..08) ───
export function tecMonthly(s: GameState, c: Country): void {
  const T = c.tec;
  // ظرفیت پژوهش (TEC-FE03/04): بودجه × سواد × دانشگاه‌ها
  const rpGain = (gdpB(c) * T.funding / 100 / 12) * (0.5 + c.popS.literacy / 150) * (1 + (T.lv.inf - 3) * 0.05) * (c.pol.policies["free_edu"] ? 1.15 : 1);
  T.rp += rpGain;
  // جذب فناوری از شرکای تجاری (TEC-FE06)
  for (const t of c.trade) {
    const tc = s.countries[t];
    if (tc && tc.tec.lv.inf > T.lv.inf && nextRand(s) < 0.15 * T.diffusion / 100) {
      T.lv.inf += 0; T.rp += rpGain * 0.1;
    }
  }
  // تکمیل پروژه‌های فعال
  for (let i = T.active.length - 1; i >= 0; i--) {
    const a = T.active[i];
    a.monthsLeft -= 1;
    if (a.monthsLeft <= 0) {
      const [dom, lvStr] = [a.id.split("_")[0], a.id.split("_")[1]];
      T.lv[dom] = Math.min(10, T.lv[dom] + 1);
      T.active.splice(i, 1);
      if (c.iso3 === s.playerIso) {
        s.news.unshift({ id: s.nextId++, day: s.day, cat: "tec", text: `🔬 دستاورد فناورانه: «${TECH_NAMES[dom]?.[T.lv[dom] - 1] ?? dom}» در دامنهٔ ${dom} تکمیل شد (سطح ${T.lv[dom]}).` });
        s.notifications.push({ id: s.nextId++, day: s.day, title: "پیشرفت فناوری", body: `سطح ${dom} به ${T.lv[dom]} رسید.`, sev: "info", read: false });
      }
    }
  }
  // زوال پیشتاز (TEC-FE08 ضد-توپُل): بزرگ‌ترین اقتصاد جهان به‌تدریج رشد پژوهشی‌اش کند می‌شود
  if (gdpB(c) > 8000) T.rp *= 0.985;
}

// ─── اطلاعات و جاسوسی (INT-FE01..06) ───
export function intelMonthly(s: GameState): void {
  const P = s.countries[s.playerIso];
  if (!P) return;
  for (let i = P.intel.ops.length - 1; i >= 0; i--) {
    const op = P.intel.ops[i];
    op.monthsLeft -= 1;
    const T = s.countries[op.target];
    if (!T) { P.intel.ops.splice(i, 1); continue; }
    if (op.monthsLeft <= 0) {
      const counter = T.intel.counterintel;
      const success = nextRand(s) < clamp(0.75 - counter / 220 - (op.kind === "coop" ? -0.2 : 0), 0.2, 0.92);
      if (success) {
        P.intel.visibility[op.target] = Math.min(3, (P.intel.visibility[op.target] ?? 0) + 1);
        if (op.kind === "spy") { T.intel.secrecy = clampP(T.intel.secrecy - 8); s.news.unshift({ id: s.nextId++, day: s.day, cat: "intel", text: `جاسوس ما در ${T.name} مستقر شد — سطح دید اطلاعاتی +۱.` }); }
        if (op.kind === "cyber") {
          const dmg = gdpB(T) * 0.004;
          T.macro.cycle -= 0.15; T.stability = clampP(T.stability - 1.5);
          s.news.unshift({ id: s.nextId++, day: s.day, cat: "intel", text: `حملهٔ سایبری موفق به زیرساخت ${T.name} — اختلال ${dmg.toFixed(1)} میلیارد دلاری.` });
          if (nextRand(s) < 0.3) { T.rel[s.playerIso] = clamp((T.rel[s.playerIso] ?? 0) - 10, -100, 100); s.news.unshift({ id: s.nextId++, day: s.day, cat: "intel", text: `${T.name} ردپای حملهٔ سایبری را به ما نسبت داد!` }); }
        }
        if (op.kind === "sat") s.news.unshift({ id: s.nextId++, day: s.day, cat: "intel", text: `ماهوارهٔ شناسایی بر فراز ${T.name} فعال شد.` });
        if (op.kind === "coop") { T.rel[s.playerIso] = clamp((T.rel[s.playerIso] ?? 0) + 8, -100, 100); s.news.unshift({ id: s.nextId++, day: s.day, cat: "intel", text: `همکاری اطلاعاتی با ${T.name} آغاز شد.` }); }
      } else {
        s.news.unshift({ id: s.nextId++, day: s.day, cat: "intel", text: `عملیات اطلاعاتی در ${T.name} لو رفت! جاسوس ما بازداشت شد.` });
        T.rel[s.playerIso] = clamp((T.rel[s.playerIso] ?? 0) - 18, -100, 100);
        P.stability = clampP(P.stability - 1);
        s.notifications.push({ id: s.nextId++, day: s.day, title: "عملیات ناموفق", body: `عملیات در ${T.name} شکست خورد؛ روابط سردتر شد.`, sev: "warn", read: false });
      }
      P.intel.ops.splice(i, 1);
    }
  }
  // AI گاهی علیه بازیکن جاسوسی می‌کند
  if (nextRand(s) < 0.1) {
    const foes = Object.values(s.countries).filter(c => (c.rel[s.playerIso] ?? 0) < -50 && c.iso3 !== s.playerIso);
    const f = pick(s, foes);
    if (f && nextRand(s) < clamp(0.3 - P.intel.counterintel / 300, 0.05, 0.3)) {
      P.macro.cycle -= 0.1; P.stability = clampP(P.stability - 1);
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "intel", text: `حملهٔ سایبری از میزبان ناشناس (ظن: ${f.name}) به شبکه‌های ما!` });
    }
  }
  // فرسایش دید اطلاعاتی (INT-FE03)
  for (const iso in P.intel.visibility) {
    if (nextRand(s) < 0.04) P.intel.visibility[iso] = Math.max(0, P.intel.visibility[iso] - 1);
  }
}

// ─── رویدادهای تصمیم بازیکن (EVT-FE05): کاتالوگ گسترده ───
export function makeDecision(s: GameState): void {
  const P = s.countries[s.playerIso];
  if (!P) return;
  const others = Object.values(s.countries).filter(c => c.iso3 !== s.playerIso);
  const kind = pick(s, [
    "generalStrike", "corruption", "techOffer", "epidemic", "energyShock", "summitInvite",
    "aidRequest", "borderTension", "refugeeWave", "discovery", "brainDrain", "hijack",
  ]);
  const gdp = gdpB(P);
  let d: Decision;
  switch (kind) {
    case "epidemic":
      d = { id: s.nextId++, kind, title: "شیوع یک بیماری واگیر", text: "وزارت بهداشت از شناسایی یک بیماری تنفسی جدید در کلان‌شهرها خبر می‌دهد؛ بستن مرزها اقتصاد را فلج می‌کند.", options: [
        { label: "قرنطینهٔ سخت", hint: "رشد ۶ ماه کند · ثبات +۶ · تلفات کم" },
        { label: "واکسن‌سازی اضطراری", hint: "هزینهٔ ۱٫۵٪ تولید · فناوری پزشکی +" },
        { label: "عادی‌انگاری", hint: "بدون هزینهٔ فوری · ریسک موج دوم" },
      ] }; break;
    case "energyShock":
      d = { id: s.nextId++, kind, title: "شوک انرژی زمستانی", text: "سرمای بی‌سابقه تقاضای گاز را منفجر کرده و شبکهٔ برق در آستانهٔ خاموشی‌های گردانی است.", options: [
        { label: "قطع صنایع انرژی‌بر", hint: "صنعت −۱۰٪ موقت · خانه‌ها گرم" },
        { label: "خرید اضطراری گاز خارجی", hint: "خزانه −۲٪ تولید · رابطه با فروشنده +" },
        { label: " خاموشی‌های گردانی", hint: "محبوبیت −۸ · بدون هزینهٔ مستقیم" },
      ] }; break;
    case "summitInvite":
      { const h = pick(s, others.filter(c => (c.rel[P.iso3] ?? 0) > -20)) ?? pick(s, others);
        d = { id: s.nextId++, kind, title: `دعوت به اجلاس ${h.name}`, text: `${h.name} برای اتحاد منطقه‌ای و کاهش تعرفه‌ها دعوت‌نامه فرستاده است؛ مخالفان می‌گویند استقلال اقتصادی به خطر می‌افتد.`, iso: h.iso3, options: [
          { label: "عضویت کامل", hint: "روابط +۱۵ · تجارت ↑ · وابستگی ↑" },
          { label: "ناظر بدون تعهد", hint: "روابط +۵" },
          { label: "رد دعوت", hint: "روابط −۸" },
        ] }; break; }
    case "aidRequest":
      { const h = pick(s, others.filter(c => c.stability < 45)) ?? pick(s, others);
        d = { id: s.nextId++, kind, title: `درخواست کمک از ${h.name}`, text: `${h.name} پس از بحران انسانی درخواست بستهٔ اضطراری کرده است؛ رسانه‌های جهان ناظرند.`, iso: h.iso3, options: [
          { label: "ارسال بستهٔ کامل", hint: "هزینهٔ ۰٫۵٪ تولید · روابط +۲۰ · وجههٔ جهانی" },
          { label: "کمک نمادین", hint: "هزینهٔ کم · روابط +۵" },
          { label: "بی‌توجهی", hint: "روابط −۱۰" },
        ] }; break; }
    case "brainDrain":
      d = { id: s.nextId++, kind, title: "موج مهاجرت نخبگان", text: "آمارها از ازدحام در سفارت‌ها برای ویزا می‌گوید؛ سرمایهٔ انسانی در حال فرار است.", options: [
        { label: "بستهٔ نگهداشت نخبگان", hint: "هزینهٔ ۰٫۴٪ تولید · فناوری پایدار" },
        { label: "سخت‌گیری خروج", hint: "نخبگان می‌مانند اما ناراضی · محبوبیت −۴" },
        { label: "بی‌عملی", hint: "پژوهش و بهره‌وری آسیب می‌بیند" },
      ] }; break;
    case "hijack":
      { const h = pick(s, others);
        d = { id: s.nextId++, kind, title: "بحران هواپیماربایی", text: `هواپیمای حامل شهروندان ما به ${h.name} هواپیماربایی شده و فرود اجباری در فرودگاهی در ${h.name} انجامیده است.`, iso: h.iso3, options: [
          { label: "عملیات کماندویی", hint: "ریسک بالا: موفقیت ۶۰٪ · محبوبیت +۱۰ در صورت موفقیت" },
          { label: "مذاکرهٔ پنهان", hint: "هزینهٔ ۰٫۲٪ تولید · روابط تغییر کم" },
          { label: "فشار دیپلماتیک", hint: "روابط −۶ · زمان بیشتر" },
        ] }; break; }
    case "generalStrike":
      d = { id: s.nextId++, kind, title: "اعتصاب سراسری کارگران", text: "اتحادیه‌های کارگری خواستار افزایش دستمزد شده‌اند؛ خیابان‌ها پر از معترض است.", options: [
        { label: "پذیرش خواسته‌ها", hint: "رفاه +۰٫۵ · محبوبیت +۵ · هزینه" },
        { label: "سرکوب معترضان", hint: "ثبات +۵ · محبوبیت −۸ · روابط دموکراسی‌ها −" },
        { label: "مذاکره و وعده", hint: "محبوبیت +۲ · ثبات +۲" },
      ] }; break;
    case "corruption":
      d = { id: s.nextId++, kind, title: "رسوایی فساد در دولت", text: "اسنادی از رشوه‌خواری چند وزیر منتشر شده؛ مطالبهٔ استیضاح بلند است.", options: [
        { label: "برکناری وزرا", hint: "محبوبیت +۴ · فساد −" },
        { label: "تحقیقات شفاف", hint: "محبوبیت +۲ · مشروعیت +" },
        { label: "دفاع از وزرا", hint: "محبوبیت −۴ · ثبات +۱" },
      ] }; break;
    case "techOffer":
      d = { id: s.nextId++, kind, title: "پیشنهاد انتقال فناوری", text: "کنسرسیومی حاضر است بستهٔ فناوری پیشرفته واگذار کند؛ منتقدان از «وابستگی» می‌گویند.", options: [
        { label: "خرید امتیاز", hint: "فناوری + · هزینهٔ ۲٪ تولید" },
        { label: "ساخت داخلی", hint: "رشد تسریع‌شدهٔ ۱۲ ماه · ۱٪ تولید" },
        { label: "رد", hint: "استقلال · بدون سود فوری" },
      ] }; break;
    case "borderTension":
      { const b = pick(s, others.filter(c => c.region === P.region));
        d = { id: s.nextId++, kind, title: `تنش مرزی با ${b?.name ?? "همسایه"}`, text: `نیروهای ${b?.name} در مرز تحرکات نشان می‌دهند؛ رسانه‌ها فضای جنگی ساخته‌اند.`, iso: b?.iso3, options: [
          { label: "دیپلماسی فعال", hint: "روابط +۸" },
          { label: "بسیج مرزی", hint: "ارتش +۲۰ هزار · روابط −۸ · محبوبیت +۳" },
          { label: "خویشتنداری", hint: "روابط +۴ · محبوبیت −۵" },
        ] }; break; }
    case "refugeeWave":
      { const r = pick(s, others.filter(c => c.stability < 50));
        d = { id: s.nextId++, kind, title: `موج پناهندگی از ${r?.name ?? "کشوری بحران‌زده"}`, text: `بحران داخلی ${r?.name} موج پناهندگان را به مرزها رسانده؛ جامعهٔ مدنی و مخالفان مواضع متفاوتی دارند.`, iso: r?.iso3, options: [
          { label: "پذیرش", hint: "جمعیت +۰٫۸ میلیون · رفاه +۰٫۳ · محبوبیت −۳" },
          { label: "بستن مرز", hint: "روابط −۸ · محبوبیت +۲" },
        ] }; break; }
    default: // discovery
      d = { id: s.nextId++, kind, title: "کشف ذخیرهٔ جدید منابع", text: "داده‌های اکتشافی از میدانی بزرگ خبر می‌دهند؛ فعالان محیط‌زیست معترض‌اند.", options: [
        { label: "فروش امتیاز به خارجی", hint: "خزانه +۳٪ تولید" },
        { label: "توسعهٔ ملی", hint: "رشد ۱۲ ماه · هزینه" },
      ] }; break;
  }
  s.pending = d;
}

// ─── زنجیره‌های علّی (EVT-FE03/04) ───
export function chainsMonthly(s: GameState): void {
  for (let i = s.chains.length - 1; i >= 0; i--) {
    const ch = s.chains[i];
    if (!ch) continue;
    if (nextRand(s) < 0.35) {
      ch.current += 1;
      if (ch.current >= ch.steps.length) {
        if (ch.iso === s.playerIso || nextRand(s) < 0.1) s.news.unshift({ id: s.nextId++, day: s.day, cat: "world", text: `⟲ روند تکمیل‌شده: ${ch.steps.join(" ← ")}.`, iso: ch.iso });
        s.chains.splice(i, 1);
      }
    }
  }
  while (s.chains.length > 30) s.chains.shift();
}

// ─── هوش مصنوعی کشورها (AIF-FE01..14) ───
export function aiMonthly(s: GameState): void {
  const majors = Object.values(s.countries).filter(c => gdpB(c) > 300 || c.nuclearArmed);
  const minors = Object.values(s.countries).filter(c => gdpB(c) <= 300 && !c.nuclearArmed);
  // بزرگ‌ها هر ماه، کوچک‌ها یک‌سوم ماه‌ها (AIF-FE12: زمان‌بندی چندعاملی)
  for (const c of majors) aiCountry(s, c, true);
  if (s.monthCount % 3 === 0) for (const c of minors) if (nextRand(s) < 0.5) aiCountry(s, c, false);
}

function aiCountry(s: GameState, c: Country, major: boolean): void {
  const gdp = gdpB(c);
  const p = c.personality;
  // هدف‌گذاری (AIF-FE01): بر اساس شخصیت و وضعیت
  const goal: "growth" | "security" | "stability" | "influence" =
    c.approval < 35 ? "stability" : c.atWar.length ? "security" : p.aggression > 0.7 && major ? "influence" : "growth";
  // مالی (AIF-FE07)
  if (goal === "stability") { c.wel = clamp(c.wel + 0.3, 0, 15); c.tax = clamp(c.tax - 0.3, 5, 60); }
  if (c.treasury < gdp * 0.008) c.tax = clamp(c.tax + 1.2, 0, 60);
  else if (c.treasury > gdp * 0.09 && c.tax > 12) c.tax -= 0.8;
  if (c.macro.inflation > 14 && c.macro.freeFloat) c.macro.cbRate = clamp(c.macro.cbRate + 0.4, 0.25, 24);
  // پژوهش و آموزش (AIF-FE07)
  c.tec.funding = clamp(c.tec.funding + (goal === "growth" ? 0.15 : 0) - (c.treasury < gdp * 0.01 ? 0.2 : 0), 0.3, 9);
  if (c.tec.active.length < 2 && nextRand(s) < 0.3) {
    const doms = Object.keys(TECH_NAMES);
    const dom = goal === "security" ? "mil" : pick(s, doms);
    const lv = c.tec.lv[dom] ?? 1;
    if (lv < 10) c.tec.active.push({ id: `${dom}_${lv}`, monthsLeft: 6 + lv * 2 });
  }
  // دیپلماسی (AIF-FE09): بهبود رابطه هدفمند
  if (nextRand(s) < 0.25) {
    const friends = Object.values(s.countries).filter(o => o.iso3 !== c.iso3 && (c.rel[o.iso3] ?? 0) > 30 && !c.trade.includes(o.iso3) && !c.allies.includes(o.iso3));
    const f = pick(s, friends);
    if (f) {
      if ((c.rel[f.iso3] ?? 0) > 70 && nextRand(s) < 0.3) {
        c.allies.push(f.iso3); f.allies.push(c.iso3);
        s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `${c.name} و ${f.name} پیمان اتحاد امضا کردند.` });
      } else if (nextRand(s) < 0.5) {
        c.trade.push(f.iso3); f.trade.push(c.iso3);
      }
    }
  }
  // تحریم هدفمند (AIF-FE09)
  if (nextRand(s) < 0.03) {
    const foes = Object.values(s.countries).filter(o => o.iso3 !== c.iso3 && (c.rel[o.iso3] ?? 0) < -70 && !o.sanctionedBy.includes(c.iso3) && c.govt === "democracy");
    const f = pick(s, foes);
    if (f && major) { f.sanctionedBy.push(c.iso3); s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `${c.name} علیه ${f.name} تحریم اعمال کرد.`, iso: f.iso3 }); }
  }
  // برنامهٔ هسته‌ای (AIF-FE10): کشورهای تحت فشار
  if (!c.nuclearArmed && c.nuclear < 100 && major && c.sanctionedBy.length >= 2 && p.risk > 0.6 && c.treasury > gdp * 0.03) {
    c.nuclear = clamp(c.nuclear + 2.5, 0, 100);
    if (c.nuclear >= 100) {
      c.nuclearArmed = true;
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "war", text: `🧨 ${c.name} به باشگاه هسته‌ای پیوست!`, iso: c.iso3 });
      for (const o of Object.values(s.countries)) if (o.iso3 !== c.iso3) o.rel[c.iso3] = clamp((o.rel[c.iso3] ?? 0) - 18, -100, 100);
    }
  }
  // روابط: فرسایش آرام
  for (const o in c.rel) { c.rel[o] *= 0.988; if (Math.abs(c.rel[o]) < 3) delete c.rel[o]; }
  // اعلام جنگ AI (AIF-FE10): بهانه‌محور و محافظه‌کار
  if (major && s.wars.length < 6 && nextRand(s) < 0.02 + p.aggression * 0.03) {
    const foes = Object.values(s.countries).filter(o =>
      o.iso3 !== c.iso3 && !c.atWar.includes(o.iso3) && !o.atWar.length &&
      (c.rel[o.iso3] ?? 0) < -65 && !c.allies.includes(o.iso3) &&
      !c.nuclearArmed === !o.nuclearArmed && // بازدارندگی
      power(s, c) > power(s, o) * 1.3 && c.region === o.region);
    const t = pick(s, foes);
    if (t) {
      s.wars.push({ a: c.iso3, b: t.iso3, score: 0, months: 0, casA: 0, casB: 0, fronts: [], exA: 0, exB: 0, aims: p.aggression > 0.8 ? "total" : "limited", blockade: 0, peaceOffer: null, orderQueue: [], theaters: 1 });
      c.atWar.push(t.iso3); t.atWar.push(c.iso3);
      c.rel[t.iso3] = -95; t.rel[c.iso3] = -95;
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "war", text: `⚔ ${c.name} به ${t.name} اعلان جنگ داد!` });
      s.notifications.push({ id: s.nextId++, day: s.day, title: "جنگ جدید", body: `${c.name} به ${t.name} حمله کرد.`, sev: "critical", read: false });
    }
  }
}
