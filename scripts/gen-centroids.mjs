// تولید جدول CENTROIDS از public/world.json — برای استان‌های رویه‌ای (GEO-005)
// خروجی: src/game/centroids.generated.ts
import { readFileSync, writeFileSync } from "node:fs";

const w = JSON.parse(readFileSync(new URL("../game/public/world.json", import.meta.url), "utf8"));

function centroid(feat) {
  // بزرگ‌ترین چندضلعی (بر اساس تعداد رئوس) → میانگین رئوس (کافی برای گیم‌پلی)
  let best = null, bestN = -1;
  for (const poly of feat.c) {
    const ring = poly[0];
    const n = ring ? ring.length : 0;
    if (n > bestN) { bestN = n; best = ring; }
  }
  if (!best) return [0, 0];
  let sx = 0, sy = 0;
  for (const [x, y] of best) { sx += x; sy += y; }
  return [sx / best.length, sy / best.length];
}

const rows = w.map(f => `  ${f.i}: [${centroid(f).map(v => +v.toFixed(2)).join(", ")}],`).sort();

const out = `// ─── مرکز جغرافیایی کشورها (GEO-005) — تولیدشده توسط scripts/gen-centroids.mjs ───
// از بزرگ‌ترین چندضلعیِ public/world.json (میانگین رئوس). ONLY-GEN: دستی ویرایش نکنید.
// کاربرد: تولید رویه‌ای استان برای کشورهای فاقد دادهٔ دستی در PROV_ROWS.
export const CENTROIDS: Record<string, [number, number]> = {
${rows.join("\n")}
};
`;
writeFileSync(new URL("../game/src/game/centroids.generated.ts", import.meta.url), out);
console.log("centroids:", rows.length);
