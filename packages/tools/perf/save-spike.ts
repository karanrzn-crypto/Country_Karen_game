/**
 * packages/tools/perf/save-spike.ts (WBS-004011).
 * Throwaway save/load harness for the protocol world (SAV.md#spike-protocol,
 * WBS-004010): ~4,500 provinces + representative entity arrays sized for a
 * 100-year world; prototype chunked container with per-chunk FNV-1a checksum;
 * 3 repeated runs; budgets: median save <= 10 s, median load <= 15 s.
 * The production save module is NOT built here.
 */
import { writeFileSync, mkdirSync, rmSync, existsSync, readFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { execSync } from "node:child_process";
import { cpus, totalmem } from "node:os";

const OUT_DIR = new URL("./artifacts/", import.meta.url).pathname;
const SAVE_PATH = "/tmp/farmandeh-save-spike.bin";

// ------------------------------------------------------------ protocol world
const WORLD = {
  provinces: { n: 4500, fields: 40 },                 // SoA columns
  countries: { n: 200, fields: 32 },
  history: { commodities: 31, weeks: 5200, fields: 5, tiers: 3 }, // 100y weekly OHLC+vol
  units: { n: 5000, fields: 16 },                     // military units
  diplomacy: { n: 200 },                              // 200x200 relation matrix
};

const MASK64 = (1n << 64n) - 1n;
function fnv1a64(bytes: Uint8Array): bigint {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < bytes.length; i++) { h ^= BigInt(bytes[i]); h = (h * 0x100000001b3n) & MASK64; }
  return h;
}

interface Chunk { id: string; data: Float64Array; }
function buildWorld(): Chunk[] {
  const chunks: Chunk[] = [];
  const mk = (n: number) => { const a = new Float64Array(n); for (let i = 0; i < n; i++) a[i] = (i * 2654435761) % 100000 / 100; return a; };
  for (let f = 0; f < WORLD.provinces.fields; f++) chunks.push({ id: `prov.f${f}`, data: mk(WORLD.provinces.n) });
  for (let f = 0; f < WORLD.countries.fields; f++) chunks.push({ id: `cty.f${f}`, data: mk(WORLD.countries.n) });
  for (let t = 0; t < WORLD.history.tiers; t++)
    for (let c = 0; c < WORLD.history.commodities; c++)
      chunks.push({ id: `hist.t${t}.c${c}`, data: mk(WORLD.history.weeks * WORLD.history.fields) });
  for (let f = 0; f < WORLD.units.fields; f++) chunks.push({ id: `unit.f${f}`, data: mk(WORLD.units.n) });
  chunks.push({ id: "diplo", data: mk(WORLD.diplomacy.n * WORLD.diplomacy.n) });
  return chunks;
}

// ------------------------------------------------- prototype container format
// header "FRMSAVE1" | u32 chunkCount | per chunk: idLen u16, id bytes, u32 compLen,
// u64 fnv(uncompressed), u8 compressed flag, payload (deflate raw when flag=1)
function saveWorld(chunks: Chunk[], compress: boolean): number {
  const parts: Buffer[] = [];
  const header = Buffer.alloc(12);
  header.write("FRMSAVE1", 0, "ascii");
  header.writeUInt32LE(chunks.length, 8);
  parts.push(header);
  for (const ch of chunks) {
    const raw = Buffer.from(ch.data.buffer, ch.data.byteOffset, ch.data.byteLength);
    const checksum = fnv1a64(new Uint8Array(raw));
    const payload = compress ? deflateSync(raw, { level: 6 }) : raw;
    const idBuf = Buffer.from(ch.id, "ascii");
    const meta = Buffer.alloc(2 + idBuf.length + 4 + 8 + 1);
    meta.writeUInt16LE(idBuf.length, 0);
    idBuf.copy(meta, 2);
    meta.writeUInt32LE(payload.length, 2 + idBuf.length);
    meta.writeBigUInt64LE(checksum, 2 + idBuf.length + 4);
    meta.writeUInt8(compress ? 1 : 0, 2 + idBuf.length + 4 + 8);
    parts.push(meta, payload);
  }
  const file = Buffer.concat(parts);
  writeFileSync(SAVE_PATH, file);
  return file.length;
}

function loadWorld(): { ok: boolean; bytes: number } {
  const file = readFileSync(SAVE_PATH);
  if (file.subarray(0, 8).toString("ascii") !== "FRMSAVE1") return { ok: false, bytes: 0 };
  const n = file.readUInt32LE(8);
  let off = 12;
  let bytes = 0;
  for (let i = 0; i < n; i++) {
    const idLen = file.readUInt16LE(off); off += 2;
    off += idLen;
    const compLen = file.readUInt32LE(off); off += 4;
    const checksum = file.readBigUInt64LE(off); off += 8;
    const compressed = file.readUInt8(off) === 1; off += 1;
    const payload = file.subarray(off, off + compLen); off += compLen;
    const raw = compressed ? inflateSync(payload) : payload;
    bytes += raw.length;
    if (fnv1a64(new Uint8Array(raw)) !== checksum) return { ok: false, bytes };
  }
  return { ok: off === file.length && bytes > 0, bytes };
}

function median(v: number[]): number { const s = [...v].sort((a, b) => a - b); return s[Math.floor(0.5 * (s.length - 1))]; }

function main() {
  const world = buildWorld();
  const worldBytes = world.reduce((a, c) => a + c.data.byteLength, 0);

  // compression choice probe: raw vs deflate-6 on one province chunk
  const probeRaw = Buffer.from(world[0].data.buffer, world[0].data.byteOffset, world[0].data.byteLength);
  const probeDef6 = deflateSync(probeRaw, { level: 6 });
  const probeDef1 = deflateSync(probeRaw, { level: 1 });
  const ratio6 = probeDef6.length / probeRaw.length;

  const saveTimes: number[] = [];
  const loadTimes: number[] = [];
  let saveSize = 0, checksumOk = false;
  for (let r = 0; r < 3; r++) {
    let t = process.hrtime.bigint();
    saveSize = saveWorld(world, true);
    saveTimes.push(Number(process.hrtime.bigint() - t) / 1e6);
    t = process.hrtime.bigint();
    const res = loadWorld();
    loadTimes.push(Number(process.hrtime.bigint() - t) / 1e6);
    checksumOk = res.ok;
  }
  // uncompressed size comparison (1 run, informational)
  const rawSize = saveWorld(world, false);

  const saveMed = median(saveTimes) / 1000, loadMed = median(loadTimes) / 1000;
  let buildId = "unknown";
  try { buildId = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim(); } catch { /* ok */ }
  const report = {
    benchmarkId: "SAV-SPIKE",
    seed: { hex: "0x" + BigInt(world.length).toString(16), scenarioId: "SAV-SPIKE-v1" },
    environment: {
      hardwareClass: "sandbox-headless (NOT the PRF#hardware reference class — budgets indicative)",
      platform: `${process.platform} ${process.arch}`, cpu: cpus()[0]?.model ?? "?", cores: cpus().length,
      totalMemGB: Math.round(totalmem() / 2 ** 30), gpuDriver: "n/a", buildId,
      nodeVersion: process.version, harnessVersion: "sav-spike/0.1.0",
    },
    protocol: {
      provinces: WORLD.provinces.n, countryCount: WORLD.countries.n,
      historyCandles: WORLD.history.commodities * WORLD.history.weeks * WORLD.history.tiers,
      chunkCount: world.length, worldBytes, runs: 3,
      budgets: { saveSeconds: 10, loadSeconds: 15, fileCapMB: 250 },
      compression: { chosen: "deflate-6 (zlib)", ratioOnProbe: Math.round(ratio6 * 1000) / 1000, level1Ratio: Math.round(probeDef1.length / probeRaw.length * 1000) / 1000 },
    },
    runStatistics: {
      saveSeconds: { warmups: 0, runs: 3, unit: "s", median: Math.round(saveMed * 1000) / 1000, p95: Math.max(...saveTimes) / 1000, min: Math.min(...saveTimes) / 1000, max: Math.max(...saveTimes) / 1000 },
      loadSeconds: { warmups: 0, runs: 3, unit: "s", median: Math.round(loadMed * 1000) / 1000, p95: Math.max(...loadTimes) / 1000, min: Math.min(...loadTimes) / 1000, max: Math.max(...loadTimes) / 1000 },
      compressedSizeMB: { warmups: 0, runs: 3, unit: "MB", median: Math.round(saveSize / 2 ** 20 * 10) / 10, p95: 0, min: 0, max: 0 },
      uncompressedSizeMB: { warmups: 0, runs: 1, unit: "MB", median: Math.round(rawSize / 2 ** 20 * 10) / 10, p95: 0, min: 0, max: 0 },
    },
    verdict: {
      "save-median<=10s": { result: saveMed <= 10 ? "pass" : "fail", measured: Math.round(saveMed * 1000) / 1000, threshold: 10, unit: "s" },
      "load-median<=15s": { result: loadMed <= 15 ? "pass" : "fail", measured: Math.round(loadMed * 1000) / 1000, threshold: 15, unit: "s" },
      "checksum-verified": { result: checksumOk ? "pass" : "fail", measured: checksumOk ? 1 : 0, threshold: 1, unit: "bool", note: "per-chunk FNV-1a 64 verified on load" },
      "size<=250MB(ASM-PRF-09)": { result: saveSize <= 250 * 2 ** 20 ? "pass" : "fail", measured: Math.round(saveSize / 2 ** 20 * 10) / 10, threshold: 250, unit: "MB" },
    },
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(`${OUT_DIR}save-spike.json`, JSON.stringify(report, null, 2) + "\n");
  if (existsSync(SAVE_PATH)) rmSync(SAVE_PATH);
  console.log(`world: ${world.length} chunks, ${(worldBytes / 2 ** 20).toFixed(1)} MB raw -> compressed ${Math.round(saveSize / 2 ** 20 * 10) / 10} MB (deflate-6, probe ratio ${ratio6.toFixed(3)})`);
  console.log(`save: median=${saveMed.toFixed(3)}s (budget <=10s) — ${report.verdict["save-median<=10s"].result}`);
  console.log(`load: median=${loadMed.toFixed(3)}s (budget <=15s) — ${report.verdict["load-median<=15s"].result}`);
  console.log(`checksums verified: ${checksumOk}; written: ${OUT_DIR}save-spike.json`);
}

main();
