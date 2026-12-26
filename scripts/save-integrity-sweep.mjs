#!/usr/bin/env node
/**
 * scripts/save-integrity-sweep.mjs — P04-RV-6 review artifact (WBS-004018):
 * an EXHAUSTIVE single-bit corruption sweep over a real packed container
 * (every byte x every bit): reads each damaged file through the full
 * reader and requires EVERY flip to be refused. The acceptance suite
 * (save.container.test.ts) locks the 1000-position seeded sweep; this
 * script proves the stronger property — 0 undetected flips across the
 * WHOLE file — as a one-off review evidence run.
 * Usage: node scripts/save-integrity-sweep.mjs [--out <path>]
 * Exit 0 = zero undetected; non-zero = holes found.
 */
import { deflateSync, inflateSync } from "node:zlib";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";
import { packSaveContainer, readSaveContainer } from "../packages/sim-core/src/save/container.ts";
import { serializeSoaChunk } from "../packages/sim-core/src/save/soa.ts";

const SEED = deriveSeed(20261226, "TC-0052-save-container");
const deflate6 = { method: 1, compress: (raw) => deflateSync(raw, { level: 6 }), decompress: (s) => inflateSync(s) };
const stamped = (v, body) => { const out = new Uint8Array(4 + body.length); new DataView(out.buffer).setUint32(0, v, true); out.set(body, 4); return out; };
const rnd = createSeededPrng(SEED);
const mk = (n) => { const v = new Float64Array(n); for (let j = 0; j < n; j++) v[j] = Math.floor(rnd.next() * 100000) / 100; return new Uint8Array(v.buffer, v.byteOffset, v.byteLength); };
const soaPayload = serializeSoaChunk({
  columns: [{ name: "population", kind: "float64" }, { name: "unrest", kind: "float64" }],
  ids: [1, 2, 3, 4],
  values: [Float64Array.from([1200.5, 3400, Number.NaN, 90.25]), Float64Array.from([0.1, -0, 0.3, 0.4])],
});
const CS = "compressed-payload";
const chunks = [
  { chunkId: 3, domainCode: "POP", schemaVersion: 1, checksumScope: CS, payload: soaPayload },
  { chunkId: 1, domainCode: "KRN", schemaVersion: 1, checksumScope: CS, payload: stamped(1, mk(120)) },
  { chunkId: 2, domainCode: "KRN", schemaVersion: 2, checksumScope: CS, payload: stamped(2, mk(80)) },
  { chunkId: 5, domainCode: "TER", schemaVersion: 1, derived: true, checksumScope: CS, payload: stamped(1, mk(30)) },
  { chunkId: 4, domainCode: "SAV", schemaVersion: 1, checksumScope: CS, payload: stamped(1, new Uint8Array(0)) },
];
const table = { 1: { domainCode: "KRN", checksumScope: CS, derived: false }, 2: { domainCode: "KRN", checksumScope: CS, derived: false }, 3: { domainCode: "POP", checksumScope: CS, derived: false }, 4: { domainCode: "SAV", checksumScope: CS, derived: false }, 5: { domainCode: "TER", checksumScope: CS, derived: true } };
const RESOLVER = (id) => table[id];
const file = packSaveContainer(chunks, {
  buildId: "farmandeh-p04-wave6",
  header: { scenarioId: 3, scenarioVersion: 1, seed: 0xfeed_face_cafe_baben, saveDay: 35, calendar: { year: 2026, month: 12, day: 27 }, stateHash: 0x1234_5678_9abc_def0n, flags: 0 },
  codec: deflate6,
});
let undetected = 0, detected = 0;
const holes = [];
for (let pos = 0; pos < file.length; pos++) {
  for (let bit = 0; bit < 8; bit++) {
    const flipped = file.slice();
    flipped[pos] ^= (1 << bit);
    try {
      readSaveContainer(flipped, { codec: deflate6, resolveChunk: RESOLVER });
      undetected++;
      holes.push({ pos, bit });
    } catch { detected++; }
  }
}
console.log(JSON.stringify({ fileLength: file.length, flips: file.length * 8, detected, undetected, holes: holes.slice(0, 10) }, null, 2));
process.exit(undetected === 0 ? 0 : 1);
