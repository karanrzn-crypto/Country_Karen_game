// ─── اجراگر هدلس آزمایشگاه موتور (BUG-REP-05 / TK006) ──────────────────────
// اجرای کامل ۱۹۲ تست شبیه‌سازی + دود ۸ کشور + GAM (اهداف/الحاق/GEO-005) در خط فرمان:
//   npm run test:engine
// کد خروج غیرصفر = حداقل یک تست شکسته است (برای CI).
// قطعیت (ARC-005): تمام newGameها seed صریح دارند — خروجی هر اجرا یکسان است.
import { runSimTests } from "./engine";
import { validateScenario } from "./scenarioValidate";
import { newGame, advanceDay, applyDecision } from "./engine";

const t0 = Date.now();
const tests = runSimTests();
const pass = tests.filter(t => t.ok).length;
const fail = tests.length - pass;

console.log("╔══════════════════════════════════════════════════╗");
console.log("║  آزمایشگاه موتور فرمانروا — نسخهٔ خط فرمان       ║");
console.log("╚══════════════════════════════════════════════════╝");

if (fail > 0) {
  console.log(`\n✗ ${fail} تست شکست خورد:\n`);
  for (const t of tests.filter(t => !t.ok)) {
    console.log(`  ✗ ${t.name}${t.detail ? ` (${t.detail})` : ""}`);
  }
} else {
  console.log(`\n✓ همهٔ ${pass} تست موفق.`);
}

// اعتبارسنجی سناریوی شروع + دود ۱۸۰ روزه برای بازیکن‌های نمونه
const scen = validateScenario(newGame("IRN", 20251220));
if (scen.errors.length > 0) {
  console.log(`\n✗ سناریو: ${scen.errors.length} خطا:`);
  for (const e of scen.errors.slice(0, 10)) console.log(`  ✗ ${e}`);
} else {
  console.log(`✓ سناریوی شروع بدون خطا (${scen.warnings?.length ?? 0} هشدار).`);
}

let smokeFail = 0;
const SMOKE_SEED = 20261226; // seed ثابت — قطعیت دود (ARC-005)
for (const iso of ["IRN", "USA", "CHN", "DEU", "NGA", "BRA", "JPN", "ZAF"]) {
  try {
    const s = newGame(iso, SMOKE_SEED);
    for (let d = 0; d < 180; d++) {
      advanceDay(s);
      if (s.pending) applyDecision(s, Math.floor(s.rngState % s.pending.options.length));
      if (s.gameOver) break;
    }
    if (s.countries[iso].pop <= 0 || !isFinite(s.countries[iso].approval)) { smokeFail++; console.log(`  ✗ دود ۱۸۰ روزه ${iso}: ناوردا شکست`); }
    else console.log(`  ✓ دود ۱۸۰ روزه ${iso}: ${s.monthCount} ماه، ${s.wars.length} جنگ، پایان بدون خطا`);
  } catch (e) {
    smokeFail++;
    console.log(`  ✗ دود ۱۸۰ روزه ${iso}: ${String(e)}`);
  }
}

// ─── GAM: اهداف راهبردی + الحاق استان (مسیر «گرفتن زمین») ────────────────
import { Actions, gdpB } from "./engine";
import { OBJECTIVES, checkObjectives, occupiedByMe, annexedByMe } from "./objectives";

let gamFail = 0;
try {
  // ۱) اهداف: ۲۴ ماه بقا → امتیاز ثبت و اعلان
  const s1 = newGame("IRN", 4041);
  if (!s1.objDone || s1.objScore !== 0 || !(s1.startGdp! > 0)) throw new Error("state اولیهٔ اهداف ناقص");
  for (let d = 0; d < 1000 && s1.monthCount < 24; d++) { advanceDay(s1); if (s1.pending) applyDecision(s1, 0); if (s1.gameOver) break; }
  if (!s1.objDone!.includes("survive")) throw new Error(`هدف بقا محقق نشد (ماه=${s1.monthCount})`);
  if ((s1.objScore ?? 0) < 10) throw new Error("امتیاز هدف ثبت نشد");
  console.log(`  ✓ GAM اهداف: ${s1.objDone!.length} هدف محقق، امتیاز ${s1.objScore}`);

  // ۲) الحاق: جنگ با کشور کوچکِ بدون هسته، پیشروی اجباری، سپس annexProvince
  const s2 = newGame("USA", 4042); // USA قدرت هسته‌ای و بزرگ — حمله به کشور بدون استان هم تست شود
  s2.speed = 0;
  const target = Object.values(s2.countries).find(c => c.iso3 !== "USA" && !c.nuclearArmed && (s2.provinces[c.iso3]?.length ?? 0) > 0 && c.govt === "authoritarian")!;
  const r1 = Actions.declareWar(s2, target.iso3);
  if (r1 !== null && !r1.startsWith("✓")) throw new Error("اعلان جنگ ناموفق: " + r1);
  const w = s2.wars.find(x => x.a === "USA" || x.b === "USA")!;
  // شبیه‌سازی ۴ ماه تا ساخته‌شدن جبهه‌ها
  for (let m = 0; m < 4; m++) for (let d = 0; d < 30; d++) advanceDay(s2);
  const fronts = w.fronts;
  if (!fronts.length) throw new Error("جبهه‌ای ساخته نشد");
  // برتری قاطع: ارتش دشمن را نصف و پیشروی را اجباری کامل کن
  s2.countries[target.iso3].army = 1;
  s2.countries["USA"].treasury = Math.max(s2.countries["USA"].treasury, gdpB(s2.countries["USA"]) * 0.05); // خزانهٔ تست
  w.score = 40;
  const prov = s2.provinces[target.iso3].find(pp => pp.id === fronts[0].prov)!;
  prov.occupiedBy = "USA"; // شبیه‌سازی سقوط استان
  const r2 = Actions.annexProvince(s2, prov.id);
  if (r2 !== null && !r2.startsWith("✓")) throw new Error("الحاق ناموفق: " + r2);
  if (!s2.provinces["USA"].some(pp => pp.id === prov.id)) throw new Error("استان به خاک USA منتقل نشد");
  if (annexedByMe(s2) < 1) throw new Error("شمارندهٔ الحاق صفر ماند");
  if (s2.countries["USA"].pop <= 0 || !isFinite(s2.countries["USA"].pop)) throw new Error("جمعیت پس از الحاق ناورد است");
  console.log(`  ✓ GAM الحاق: استان «${prov.name}» ضمیمه شد؛ جمعیت ${s2.countries["USA"].pop.toFixed(1)}م، الحاقی ${annexedByMe(s2)}`);

  // ۳) الحاق بدون اشغال باید خطا بدهد
  const s3 = newGame("USA", 4043);
  const t3 = Object.values(s3.countries).find(c => c.iso3 !== "USA" && !c.nuclearArmed && (s3.provinces[c.iso3]?.length ?? 0) > 0)!;
  Actions.declareWar(s3, t3.iso3);
  const w3 = s3.wars[0];
  w3.score = 50;
  const anyProv = s3.provinces[t3.iso3][0];
  const r3 = Actions.annexProvince(s3, anyProv.id);
  if (r3 === null) throw new Error("الحاق بدون اشغال نباید موفق شود");
  console.log(`  ✓ GAM گارد: الحاق بدون اشغال رد شد («${r3.slice(0, 28)}…»)`);

  // ۳.۵) GEO-005 رگرسیون: جنگ با کشورِ «فقط-رویه‌ای» (مثل عراق — بدون PROV_ROWS)
  // باید جبهه بسازد، پیشروی مثبت بگیرد و به اشغال برسد (باگ «نمی‌شود سرزمین گرفت»)
  {
    const s2b = newGame("IRN", 4044);
    const handWritten = new Set(["IRN","USA","CHN","RUS","DEU","GBR","FRA","IND","JPN","TUR","BRA","SAU","UKR","POL","EGY","PAK","TWN","KOR","ITA","ESP","CAN","AUS","MEX","IDN","NGA","ZAF","ARG","KAZ","VNM","THA","PRK","ISR","ARE"]);
    const target2 = Object.values(s2b.countries).find(c => !handWritten.has(c.iso3) && !c.nuclearArmed && s2b.provinces[c.iso3]?.length >= 3)!;
    if (!target2) throw new Error("کشور فقط-رویه‌ای برای تست پیدا نشد");
    Actions.declareWar(s2b, target2.iso3);
    const w2b = s2b.wars.find(x => x.a === "IRN" || x.b === "IRN")!;
    for (let m = 0; m < 4; m++) for (let d = 0; d < 30; d++) advanceDay(s2b);
    if (!w2b.fronts.length) throw new Error(`GEO-005: جبهه برای ${target2.iso3} (رویه‌ای) ساخته نشد`);
    // تخصیص کامل نیرو + برتری قاطع → باید در ~۱۸ ماه به اشغال برسد
    s2b.countries[target2.iso3].army = 1;
    for (const f of w2b.fronts) { f.committedA = 90; f.committedB = 10; }
    let occupied = 0, guard = 0;
    while (occupied === 0 && guard++ < 20 * 30) {
      advanceDay(s2b);
      occupied = (s2b.provinces[target2.iso3] ?? []).filter(pp => pp.occupiedBy === "IRN").length;
      if (s2b.pending) applyDecision(s2b, s2b.wars.some(x => x.a === "IRN" || x.b === "IRN") ? 1 : 0); // رد پیشنهاد صلح
    }
    if (occupied === 0) throw new Error("GEO-005: پیشروی جبهه به اشغال نرسید");
    const occProv = s2b.provinces[target2.iso3].find(pp => pp.occupiedBy === "IRN")!;
    const occBefore = occupiedByMe(s2b);
    if (occBefore < 1) throw new Error("GEO-005: شمارندهٔ اشغال پیش از الحاق صفر ماند");
    const r2b = Actions.annexProvince(s2b, occProv.id);
    if (r2b !== null && !r2b.startsWith("✓")) throw new Error("GEO-005: الحاق استان رویه‌ای ناموفق: " + r2b);
    // الحاق مالکیت را منتقل می‌کند و occupiedBy استان الحاقی را پاک می‌کند (engine.ts annexProvince)؛
    // پس اگر تنها استانِ اشغالی الحاق شود، occupiedByMe=0 پس از الحاق «رفتار صحیح» است.
    // ملاک‌های درست: انتقال خاک به IRN + شمارندهٔ الحاق + ناوردای جمعیت:
    if (!s2b.provinces["IRN"].some(pp => pp.id === occProv.id)) throw new Error("GEO-005: استان به خاک IRN منتقل نشد");
    if (annexedByMe(s2b) < 1) throw new Error("GEO-005: شمارندهٔ الحاق صفر ماند");
    if (s2b.countries["IRN"].pop <= 0 || !isFinite(s2b.countries["IRN"].pop)) throw new Error("GEO-005: جمعیت پس از الحاق ناورد است");
    console.log(`  ✓ GEO-005 فتح کشور فقط-رویه‌ای: ${target2.name} — جبهه=${w2b.fronts.length}، اشغال=${occBefore}، الحاق «${occProv.name}» موفق (${guard / 30 | 0} ماه)`);
  }

  // ۴) همهٔ اهداف باید قابل ارزیابی باشند (بدون استثنا/NaN)
  for (const o of OBJECTIVES) {
    const cur = o.current(s2), tgt = o.target(s2);
    if (!isFinite(cur) || !isFinite(tgt)) throw new Error(`هدف ${o.id}: مقدار ناورد`);
  }
  checkObjectives(s2);
  console.log(`  ✓ GAM ورودی‌ها: ${OBJECTIVES.length} هدف همگی قابل ارزیابی`);
} catch (e) {
  gamFail++;
  console.log(`  ✗ GAM: ${String(e)}`);
}

const ms = Date.now() - t0;
console.log(`\n──────────────────────────────────────────────────`);
console.log(`نتیجهٔ نهایی: ${pass}/${tests.length} تست · دود: ${smokeFail === 0 ? "سالم" : smokeFail + " شکست"} · GAM: ${gamFail === 0 ? "سالم" : gamFail + " شکست"} · ${ms}ms`);
if (fail > 0 || scen.errors.length > 0 || smokeFail > 0 || gamFail > 0) {
  process.exit(1);
}
