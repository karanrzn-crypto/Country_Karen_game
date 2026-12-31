// Independent audit (strict-review pass), adjusted to the FND-P5 policy:
// - landcover: tiles ARE committed -> full byte check (sha256 + header row/col + magic)
// - terrain: tiles untracked (machine-local) -> ledger-only consistency
//   (id <-> row/col <-> file <-> totals), byte re-derivation is recover_terrain_tiles.py
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const ROOT = "/home/z/my-project/game-v2/data/geo";
const pad = (n) => String(n).padStart(2, "0");

function ledgerAudit(kind, dir) {
  const m = JSON.parse(readFileSync(`${ROOT}/${dir}/manifest.json`, "utf8"));
  let bad = 0, bytes = 0, land = 0, shaBad = 0, headerBad = 0, magicBad = 0;
  for (const t of m.tiles) {
    const expectId = `r${pad(t.row)}c${pad(t.col)}`;
    if (t.id !== expectId || t.file !== `tiles/${expectId}.bin`) { bad++; console.log(`ID-MISMATCH ${kind} ${t.id} vs ${expectId} file=${t.file}`); }
    bytes += t.bytes; land += t.landCells;
    if (kind === "landcover") {
      const raw = readFileSync(`${ROOT}/${dir}/${t.file}`);
      const sha = createHash("sha256").update(raw).digest("hex");
      if (sha !== t.sha256) { shaBad++; console.log(`SHA-MISMATCH ${kind} ${t.id}`); }
      const magic = String.fromCharCode(raw[0], raw[1], raw[2], raw[3]);
      const tr = raw[4] | (raw[5] << 8), tc = raw[6] | (raw[7] << 8);
      if (tr !== t.row || tc !== t.col) { headerBad++; console.log(`HEADER-MISMATCH ${kind} ${t.id} header r${tr}c${tc}`); }
      if (magic !== "GCL1") { magicBad++; console.log(`MAGIC ${kind} ${t.id} ${magic}`); }
      if (raw.length !== t.bytes) { shaBad++; console.log(`BYTES-MISMATCH ${kind} ${t.id} ${raw.length} vs ${t.bytes}`); }
    }
  }
  const totalsMatch = m.totals.tileCount === m.tiles.length && m.totals.storedBytes === bytes && m.totals.landCells === land;
  console.log(`${kind}: tiles=${m.tiles.length} ledgerIdFileBad=${bad} shaBad=${shaBad} headerBad=${headerBad} magicBad=${magicBad} totalsMatch=${totalsMatch} storedMB=${(bytes/1048576).toFixed(1)} landCells=${land}`);
  return totalsMatch && bad === 0 && shaBad === 0 && headerBad === 0 && magicBad === 0;
}

const lcOk = ledgerAudit("landcover", "landcover");
const terrOk = ledgerAudit("terrain", "terrain");
console.log(lcOk && terrOk ? "AUDIT PASS" : "AUDIT FAIL");
