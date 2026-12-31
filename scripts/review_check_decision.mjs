// Independent cross-check: DISTRICTS_SOURCE_DECISION constant vs committed JSON
// (strict-review pass; not part of the repo test suite)
import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync("/home/z/my-project/game-v2/packages/sim-data/geo/src/districts-decision.ts", "utf8");
const start = src.indexOf("export const DISTRICTS_SOURCE_DECISION");
const objStart = src.indexOf("{", start);
// find matching closing brace at depth 0
let depth = 0, end = -1;
for (let i = objStart; i < src.length; i++) {
  if (src[i] === "{") depth++;
  else if (src[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
}
const literal = src.slice(objStart, end);
const obj = eval("(" + literal + ")");
const serialized = JSON.stringify(obj, null, 1) + "\n";
const committed = readFileSync("/home/z/my-project/game-v2/data/geo/districts-source-decision.json", "utf8");
console.log("byte-equal:", serialized === committed);
console.log("serialized bytes:", serialized.length, "committed bytes:", committed.length);
if (serialized !== committed) {
  writeFileSync("/tmp/decision_serialized.json", serialized);
  console.log("MISMATCH — serialized copy written to /tmp/decision_serialized.json");
}
// also validate the committed record with the validator logic mirrored: count checks
const rec = JSON.parse(committed);
const fallbacks = rec.candidates.filter(c => c.verdict === "chosen-fallback");
console.log("candidates:", rec.candidates.length, "fallbacks:", fallbacks.length, "type:", rec.type);
console.log("baseline mode/owner:", rec.baseline.mode, rec.baseline.owner, "baseLayers:", rec.baseline.baseLayers.length);
