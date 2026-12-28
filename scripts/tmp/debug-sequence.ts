// دیباگ ۹: توالی رئوس مرز در هر دو حلقه — آیا زنجیره‌ها یکسان‌اند؟
import { loadProvinces } from "../../game-v2/packages/sim-data/geo/tests/geo-data-helper.ts";

const provinces = loadProvinces();
const A = 770; // Basel-Landschaft
const B = 777; // Jura

function ringKeySequences(idx: number): string[][] {
  const seqs: string[][] = [];
  const g = provinces[idx]!.geometry!;
  const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  for (const part of parts) {
    for (const ring of part) {
      const seq: string[] = [];
      const m = ring.length - 1;
      for (let i = 0; i < m; i++) seq.push(ring[i]!.map((v) => v.toFixed(6)).join(","));
      seqs.push(seq);
    }
  }
  return seqs;
}

const seqsA = ringKeySequences(A);
const seqsB = ringKeySequences(B);
const setB = new Set<string>();
for (const s of seqsB) for (const v of s) setB.add(v);

// در حلقهٔ اصلی A، رئوس مشترک با B را پیدا کن و پنجرهٔ اطرافشان را چاپ کن
const mainA = seqsA[0]!;
console.log("حلقهٔ اصلی A:", mainA.length, "رأس");
const commonIdx: number[] = [];
mainA.forEach((v, i) => {
  if (setB.has(v)) commonIdx.push(i);
});
console.log("اندیس‌های رئوس مشترک در A:", commonIdx.join(", "));

// پنجره: از ۲ رأس قبل اولین مشترک تا ۲ بعد آخرین مشترک (فرض پیوستگی)
if (commonIdx.length > 0) {
  const first = commonIdx[0]!;
  const last = commonIdx[commonIdx.length - 1]!;
  const n = mainA.length;
  console.log("\n--- پنجرهٔ A (از -۲ تا +۲ دور برد مشترک) ---");
  for (let i = (first - 2 + n) % n; ; i = (i + 1) % n) {
    const marker = setB.has(mainA[i]!) ? "*" : " ";
    console.log(`${marker} A[${i}] = ${mainA[i]}`);
    if (i === (last + 2) % n) break;
  }
  // آیا مشترک‌ها متوالی‌اند؟
  let contiguous = true;
  for (let k = 1; k < commonIdx.length; k++) {
    if ((commonIdx[k - 1]! + 1) % n !== commonIdx[k]) contiguous = false;
  }
  console.log("\nمتوالی‌اند؟", contiguous);
}
