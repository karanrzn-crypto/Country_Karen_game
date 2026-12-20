// تست پایداری بلندمدت: ۱۲۰ ماه موتور کامل + اسکن NaN + زمان‌سنجی
import { newGame, monthlyUpdate, gdpB } from "/home/z/my-project/game/src/game/engine";

const s = newGame("IRN", 20251220);
const t0 = Date.now();
let maxMs = 0;
for (let m = 0; m < 120; m++) {
  const t1 = Date.now();
  monthlyUpdate(s);
  const dt = Date.now() - t1;
  if (dt > maxMs) maxMs = dt;
}
const total = Date.now() - t0;

function scan(x: unknown, path: string, errs: string[], depth = 0): void {
  if (depth > 7 || errs.length > 5) return;
  if (typeof x === "number") { if (!isFinite(x)) errs.push(path); return; }
  if (x === null || x === undefined) return;
  if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 30); i++) scan(x[i], `${path}[${i}]`, errs, depth + 1); return; }
  if (typeof x === "object") for (const k of Object.keys(x as object)) scan((x as Record<string, unknown>)[k], `${path}.${k}`, errs, depth + 1);
}

const errs: string[] = [];
let deepCount = 0, withDeep = 0;
for (const iso in s.countries) {
  const c = s.countries[iso];
  scan(c, iso, errs);
  if (c.deep) { withDeep++; if (c.deep.ai && c.deep.ele && c.deep.law && c.deep.war) deepCount++; }
}
const P = s.countries.IRN;
console.log(`120m: ${total}ms total, slowest month: ${maxMs}ms`);
console.log(`countries: ${Object.keys(s.countries).length}, full deep: ${deepCount}/${withDeep}`);
console.log(`IRN: pop=${P.pop.toFixed(1)}M gdpPc=${P.gdpPc.toFixed(0)} infl=${P.macro.inflation.toFixed(1)} stab=${P.stability.toFixed(0)} rel=${Object.keys(P.rel).length}`);
console.log(`wars=${s.wars.length} treaties=${s.treaties.length} news=${s.news.length} gameOver=${s.gameOver}`);
console.log(`NaN/Inf errors: ${errs.length}${errs.length ? " -> " + errs.join(", ") : ""}`);
console.log(errs.length === 0 && maxMs < 2500 ? "STABILITY_OK" : "STABILITY_FAIL");
