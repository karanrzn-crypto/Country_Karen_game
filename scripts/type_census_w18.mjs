// type_census_w18.mjs — INDEPENDENT type-surface enumeration for the
// WBS-008063 review. Values were verified against the RUNTIME (node
// import of both anchors — ground truth). Types are enumerated here by
// a line-based state machine over the anchor files (a different
// implementation and language than the Python generator), then
// cross-checked against the two module docs.
import fs from "node:fs";

function stripBlockComments(src) {
  // a small definite scanner: no regex backtracking over the whole file
  let out = "";
  let i = 0;
  while (i < src.length) {
    if (src[i] === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
      out += " ";
    } else if (src[i] === '"' || src[i] === "'") {
      const q = src[i];
      out += q; i++;
      while (i < src.length && src[i] !== q) {
        if (src[i] === "\\") { out += src[i]; i++; }
        out += src[i]; i++;
      }
      out += q; i++;
    } else { out += src[i]; i++; }
  }
  return out;
}

function typeNamesOf(anchorPath) {
  const src = stripBlockComments(fs.readFileSync(anchorPath, "utf8"));
  const lines = src.split("\n");
  const typeNames = new Set();
  // state: are we inside an import { or export { block? of which kind?
  let mode = null; // null | "import" | "export" | "export-type"
  for (const raw of lines) {
    const line = raw.trim();
    if (mode === null) {
      const mImp = line.match(/^import\s+(type\s+)?\{/);
      const mExp = line.match(/^export\s+(type\s+)?\{/);
      if (mImp) mode = "import";
      else if (mExp) mode = mExp[1] ? "export-type" : "export";
      else continue;
    }
    // collect entries until the closing brace on this or a later line
    const closeIdx = line.indexOf("}");
    const seg = line.replace(/^[^{]*\{/, "").substring(0, closeIdx === -1 ? undefined : closeIdx - line.indexOf("{") - 1 + line.replace(/^[^{]*\{/, "").length);
    // simpler: strip any leading "import...{" / "export...{" prefix and trailing "} ..."
    let body = line;
    if (/^(import|export)\s/.test(body) && body.includes("{")) body = body.slice(body.indexOf("{") + 1);
    if (mode && body.includes("}")) body = body.slice(0, body.indexOf("}"));
    for (const entry of body.split(",")) {
      const t = entry.trim();
      if (!t) continue;
      if (t.startsWith("type ")) typeNames.add(t.slice(5).trim());
      else if (mode === "export-type") typeNames.add(t);
      // value entries in import mode: remember nothing (types only come
      // from `type X` inline markers or export type blocks)
    }
    if (closeIdx !== -1 || line.includes("}")) mode = null;
  }
  return [...typeNames].sort();
}

const geoTypes = typeNamesOf("/home/z/my-project/game-v2/packages/sim-data/geo/src/index.ts");
const rmTypes = typeNamesOf("/home/z/my-project/game-v2/packages/render-map/src/index.ts");
console.log("geo type exports (independent JS scanner):", geoTypes.length);
console.log("render-map type exports (independent JS scanner):", rmTypes.length);

const geoDoc = fs.readFileSync("/home/z/my-project/game-v2/docs/modules/geo-sim-data.md", "utf8");
const rmDoc = fs.readFileSync("/home/z/my-project/game-v2/docs/modules/geo-render-map.md", "utf8");

const runtime = JSON.parse(fs.readFileSync("/home/z/my-project/scripts/runtime_values_w18.json", "utf8"));
const miss = {
  geoTypes: geoTypes.filter((n) => !geoDoc.includes("`" + n + "`")),
  geoValues: runtime.geo.filter((n) => !geoDoc.includes("`" + n + "`")),
  rmTypes: rmTypes.filter((n) => !rmDoc.includes("`" + n + "`")),
  rmValues: runtime.rm.filter((n) => !rmDoc.includes("`" + n + "`")),
};
console.log("geo types missing:", miss.geoTypes.length, miss.geoTypes.slice(0, 8));
console.log("geo values missing:", miss.geoValues.length, miss.geoValues.slice(0, 8));
console.log("render-map types missing:", miss.rmTypes.length, miss.rmTypes.slice(0, 8));
console.log("render-map values missing:", miss.rmValues.length, miss.rmValues.slice(0, 8));
const totalMiss = miss.geoTypes.length + miss.geoValues.length + miss.rmTypes.length + miss.rmValues.length;
console.log(`TOTALS: geo ${runtime.geo.length + geoTypes.length} (${runtime.geo.length} values + ${geoTypes.length} types), render-map ${runtime.rm.length + rmTypes.length} (${runtime.rm.length} values + ${rmTypes.length} types)`);
console.log(totalMiss === 0 ? "CENSUS VERDICT: ALL PRESENT — 0 missing" : `CENSUS VERDICT: ${totalMiss} MISSING`);
