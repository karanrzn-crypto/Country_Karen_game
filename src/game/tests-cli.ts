// ─── اجراگر هدلس آزمایشگاه موتور (BUG-REP-05 / TK006) ──────────────────────
// اجرای کامل ۱۶۴ تست شبیه‌سازی در خط فرمان:
//   npm run test:engine
// کد خروج غیرصفر = حداقل یک تست شکسته است (برای CI).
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
for (const iso of ["IRN", "USA", "CHN", "DEU", "NGA", "BRA", "JPN", "ZAF"]) {
  try {
    const s = newGame(iso);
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

const ms = Date.now() - t0;
console.log(`\n──────────────────────────────────────────────────`);
console.log(`نتیجهٔ نهایی: ${pass}/${tests.length} تست · دود: ${smokeFail === 0 ? "سالم" : smokeFail + " شکست"} · ${ms}ms`);
if (fail > 0 || scen.errors.length > 0 || smokeFail > 0) {
  process.exit(1);
}
