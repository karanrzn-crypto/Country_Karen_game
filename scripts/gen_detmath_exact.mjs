/**
 * scripts/gen_detmath_exact.mjs — WBS-002020 exact-bit companion.
 *
 * Reads the mpmath reference table (tests-artifacts-detmath-ref.json),
 * runs the sim-core implementation on every point, records the EXACT output
 * (bit-stable repr via Float64 -> string round-trip) and the measured
 * relative error vs the reference, then writes the merged golden fixture to
 * packages/sim-core/tests/fixtures/detmath.golden.json.
 *
 * Run once from the repo root; the golden file is committed (evidence GR).
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { detExp, detLog, detPow, lerp } from "../packages/sim-core/src/kernel/detmath.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REF = join(ROOT, "tests-artifacts-detmath-ref.json");
const OUT = join(ROOT, "packages/sim-core/tests/fixtures/detmath.golden.json");

const table = JSON.parse(readFileSync(REF, "utf8"));

// exact bit repr: JSON round-trip of a double preserves all 64 bits when
// written via toPrecision(17); use the shortest round-trip form (toString
// is shortest-round-trip in JS) — identical across engines.
const exact = (v) => (Number.isNaN(v) ? "NaN" : v.toString());

function relErr(got, ref, domain) {
  if (Number.isNaN(got)) return Number.NaN;
  // Domain edges carry no meaningful relative error: beyond MAX_DOUBLE the
  // only target is +Inf; inside the subnormal tail doubles keep 1-2 digits
  // of precision (tests assert the exact bits plus edge-set membership).
  if (domain === "overflow" || domain === "subnormal") return Number.NaN;
  if (ref === 0) return got === 0 ? 0 : Number.POSITIVE_INFINITY;
  const d = Math.abs(got - ref);
  return d / (Math.abs(ref) || Number.MIN_VALUE);
}

let maxExpErr = 0;
let maxLogErr = 0;
let maxPowErr = 0;

for (const row of table.exp) {
  const got = detExp(row.x);
  row.exact = exact(got);
  row.relErr = relErr(got, Number(row.ref), row.domain);
  if (Number.isFinite(row.relErr)) maxExpErr = Math.max(maxExpErr, row.relErr);
}
for (const row of table.log) {
  const got = detLog(row.x);
  row.exact = exact(got);
  row.relErr = relErr(got, Number(row.ref), row.domain);
  if (Number.isFinite(row.relErr)) maxLogErr = Math.max(maxLogErr, row.relErr);
}
for (const row of table.pow) {
  const got = detPow(row.b, row.e);
  row.exact = exact(got);
  row.relErr = relErr(got, Number(row.ref), row.domain);
  if (Number.isFinite(row.relErr)) maxPowErr = Math.max(maxPowErr, row.relErr);
}
for (const row of table.lerp) {
  const got = lerp(row.a, row.b, row.t);
  row.exact = exact(got);
  row.relErr = relErr(got, Number(row.ref), row.domain);
}

table.measuredMaxRelativeError = {
  exp: maxExpErr,
  log: maxLogErr,
  pow: maxPowErr,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(table, null, 1) + "\n");
console.log(
  `detmath golden: exp maxRelErr=${maxExpErr.toExponential(3)} log maxRelErr=${maxLogErr.toExponential(3)} pow maxRelErr=${maxPowErr.toExponential(3)} -> ${OUT}`,
);
