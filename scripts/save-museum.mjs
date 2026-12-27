#!/usr/bin/env node
/**
 * scripts/save-museum.mjs — the SAVE MUSEUM generator (WBS-004021
 * fixtures + WBS-004019 golden damaged fixtures, spec SAV
 * #container "save museum": one golden save per released format version
 * with its expected state hash; migration tests migrate every version to
 * the current one and compare against the reference hash).
 *
 * What it generates (all deterministic — seeded, no wall clock in the
 * content; re-running reproduces byte-identical files):
 *
 *   packages/sim-core/tests/fixtures/save-museum/
 *     v1.sav, v2.sav, v3.sav   — one save per HISTORICAL format version of
 *                                 a simulated 4-version chain (v1..v4):
 *                                 the SAME logical world serialized in the
 *                                 layout its version used;
 *     manifest.json             — the world seed, the chain description,
 *                                 the REFERENCE state hash of the directly
 *                                 built v4 image, per-fixture metadata and
 *                                 the damaged files' expected error codes;
 *     corrupted-truncated.sav   — WBS-004019 golden: a file cut inside the
 *                                 payload area (ERR_TRUNCATED);
 *     corrupted-bitflip.sav     — WBS-004019 golden: one byte flipped
 *                                 inside chunk KRN/1's payload (the
 *                                 integrity net refuses it);
 *     corrupted-reordered.sav   — WBS-004019 golden: chunk-table rows 0
 *                                 and 3 swapped (ERR_CHUNK_ORDER).
 *
 * The script SELF-VERIFIES before writing: every museum fixture migrates
 * to v4 and reproduces the reference hash, and every damaged file is
 * refused by the reader. Exit 0 = museum verified and written; non-zero =
 * a fixture failed its own generation gate (nothing is written).
 *
 * Usage: node scripts/save-museum.mjs [--out <dir>] [--force]
 *   --out    override the output directory (default the fixtures dir)
 *   --force  rewrite the files even if they already exist
 */
import { deflateSync, inflateSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";
import { packSaveContainer, readSaveContainer } from "../packages/sim-core/src/save/container.ts";
import { MigrationChain, hashMigrationImage, hashMigrationImageHex } from "../packages/sim-core/src/save/migrate.ts";
import { checksum32 } from "../packages/sim-core/src/save/checksum.ts";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DEFAULT_OUT = join(ROOT, "packages/sim-core/tests/fixtures/save-museum");
const outDir = argValue("--out") ?? DEFAULT_OUT;
const force = process.argv.includes("--force");

function argValue(flag) {
  const at = process.argv.indexOf(flag);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

function fail(message) {
  console.error(`save-museum: ${message}`);
  process.exit(2);
}

/** The deflate-6 codec every fixture uses (the spike-recorded choice). */
const deflate6 = {
  method: 1,
  compress: (raw) => deflateSync(raw, { level: 6 }),
  decompress: (stored) => inflateSync(stored),
};

// ── the museum world (a simulated 4-version chain over one logical state) ──
//
// Logical state: 64 float64 values + their rank table (derived index).
//   v1: chunk KRN/1 (schema 1) — stamp(1) + values
//   v2: chunk KRN/1 (schema 2) — stamp(2) + u32 count + values
//   v3: + chunk POP/2 (schema 1, derived) — stamp(1) + u32 ranks
//   v4: KRN/1 (schema 3) and POP/2 (schema 2) both grow a u32 checksum
//       trailer over their own pre-trailer bytes
const MUSEUM_SEED = deriveSeed(20261226, "save-museum");
const VALUES_LENGTH = 64;
const CURRENT_VERSION = 4;

function museumValues() {
  const rnd = createSeededPrng(MUSEUM_SEED);
  const values = new Float64Array(VALUES_LENGTH);
  for (let i = 0; i < VALUES_LENGTH; i++) values[i] = Math.floor(rnd.next() * 100_000) / 100;
  return values;
}

/** Deterministic ranks: ascending by (value, index) — ties by index. */
function ranksOf(values) {
  const order = [];
  for (let i = 0; i < values.length; i++) order.push(i);
  order.sort((a, b) => (values[a] - values[b]) || (a - b));
  const ranks = new Uint32Array(values.length);
  for (let rank = 0; rank < order.length; rank++) ranks[order[rank]] = rank;
  return ranks;
}

function stamp(version, body) {
  const out = new Uint8Array(4 + body.length);
  new DataView(out.buffer).setUint32(0, version, true);
  out.set(body, 4);
  return out;
}

function u32Bytes(value) {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]);
}

/** The v4 trailer: low-32 FNV checksum of the payload's pre-trailer bytes. */
function withTrailer(version, bodyBytes) {
  const without = stamp(version, bodyBytes);
  return new Uint8Array([...without, ...u32Bytes(checksum32(without))]);
}

const values = museumValues();
const valuesBytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
const ranks = ranksOf(values);
const ranksBytes = new Uint8Array(ranks.buffer, ranks.byteOffset, ranks.byteLength);

const payloadV1 = stamp(1, valuesBytes);
const payloadV2 = stamp(2, new Uint8Array([...u32Bytes(VALUES_LENGTH), ...valuesBytes]));
const payloadRanksV1 = stamp(1, ranksBytes);
const payloadV4Krn = withTrailer(3, new Uint8Array([...u32Bytes(VALUES_LENGTH), ...valuesBytes]));
const payloadV4Pop = withTrailer(2, ranksBytes);

const MUSEUM_HEADER = {
  scenarioId: 3,
  scenarioVersion: 1,
  seed: 0x5eed_1a7e_600d_f00dn,
  saveDay: 360,
  calendar: { year: 2027, month: 3, day: 1 },
  flags: 0,
};

/** The image of the world at each version (stateHash stamped after). */
function imageAt(version) {
  const header = { ...MUSEUM_HEADER, stateHash: 0n };
  if (version === 1) {
    return { header, chunks: [{ chunkId: 1, domainCode: "KRN", schemaVersion: 1, payload: payloadV1 }] };
  }
  if (version === 2) {
    return { header, chunks: [{ chunkId: 1, domainCode: "KRN", schemaVersion: 2, payload: payloadV2 }] };
  }
  if (version === 3) {
    return {
      header,
      chunks: [
        { chunkId: 1, domainCode: "KRN", schemaVersion: 2, payload: payloadV2 },
        { chunkId: 2, domainCode: "POP", schemaVersion: 1, derived: true, payload: payloadRanksV1 },
      ],
    };
  }
  return {
    header,
    chunks: [
      { chunkId: 1, domainCode: "KRN", schemaVersion: 3, payload: payloadV4Krn },
      { chunkId: 2, domainCode: "POP", schemaVersion: 2, derived: true, payload: payloadV4Pop },
    ],
  };
}

/** Re-stamp the stateHash of an image (the per-step contract). */
function rehash(image) {
  return { ...image, header: { ...image.header, stateHash: hashMigrationImage(image) } };
}

/**
 * The museum migration chain (M1->2, M2->3, M3->4) — pure steps that
 * PARSE the incoming payload and REBUILD it in the next version's layout
 * (never constant passthrough: a step that ignores its input cannot
 * migrate a real save).
 */
function museumChain() {
  return new MigrationChain([
    {
      // v1 -> v2: the u32 count header grows in front of the raw values
      fromVersion: 1,
      migrate: (image) => {
        const chunks = image.chunks.map((c) => {
          if (c.chunkId !== 1) return c;
          const body = c.payload.subarray(4); // the raw float64 values
          const next = stamp(2, new Uint8Array([...u32Bytes(body.length / 8), ...body]));
          return { ...c, schemaVersion: 2, payload: next };
        });
        return rehash({ ...image, chunks });
      },
    },
    {
      // v2 -> v3: the derived POP rank chunk appears (built from values)
      fromVersion: 2,
      migrate: (image) => {
        const krn = image.chunks.find((c) => c.chunkId === 1);
        if (krn === undefined) fail("M2->3: no KRN/1 chunk in the image");
        const valuesBody = krn.payload.subarray(8); // stamp(4) + count(4)
        const parsed = new Float64Array(valuesBody.length / 8);
        for (let i = 0; i < parsed.length; i++) {
          parsed[i] = new DataView(valuesBody.buffer, valuesBody.byteOffset + i * 8, 8).getFloat64(0, true);
        }
        const ranksNow = ranksOf(parsed);
        const ranksBody = new Uint8Array(ranksNow.buffer, ranksNow.byteOffset, ranksNow.byteLength);
        const chunks = [
          ...image.chunks,
          { chunkId: 2, domainCode: "POP", schemaVersion: 1, derived: true, payload: stamp(1, ranksBody) },
        ];
        return rehash({ ...image, chunks });
      },
    },
    {
      // v3 -> v4: both chunks grow a low-32 FNV trailer, schemas bump
      fromVersion: 3,
      migrate: (image) => {
        const chunks = image.chunks.map((c) => {
          if (c.chunkId === 1) {
            return { ...c, schemaVersion: 3, payload: withTrailer(3, c.payload.subarray(4)) };
          }
          if (c.chunkId === 2) {
            return { ...c, schemaVersion: 2, payload: withTrailer(2, c.payload.subarray(4)) };
          }
          return c;
        });
        return rehash({ ...image, chunks });
      },
    },
  ]);
}

/** Pack one museum fixture: the image at `version` in a real container. */
function packMuseumFixture(version) {
  const image = imageAt(version);
  const stateHash = hashMigrationImage(image);
  const chunkInputs = image.chunks.map((c) => ({
    chunkId: c.chunkId,
    domainCode: c.domainCode,
    schemaVersion: c.schemaVersion,
    derived: c.derived === true,
    checksumScope: "compressed-payload",
    payload: c.payload,
  }));
  const file = packSaveContainer(chunkInputs, {
    buildId: "farmandeh-save-museum",
    header: { ...MUSEUM_HEADER, formatVersion: version, stateHash },
    codec: deflate6,
  });
  return { file, stateHashHex: stateHash.toString(16).padStart(16, "0") };
}

const MUSEUM_RESOLVER = (numericId) => {
  const table = {
    1: { domainCode: "KRN", checksumScope: "compressed-payload", derived: false },
    2: { domainCode: "POP", checksumScope: "compressed-payload", derived: true },
  };
  return table[numericId];
};

// ── the damaged fixtures (WBS-004019 goldens — the TC-0054 world) ──
const CORRUPTION_SEED = deriveSeed(20261226, "TC-0054-save-corruption");

function corruptionWorld() {
  const rnd = createSeededPrng(CORRUPTION_SEED);
  const mk = (n) => {
    const v = new Float64Array(n);
    for (let j = 0; j < n; j++) v[j] = Math.floor(rnd.next() * 100_000) / 100;
    return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  };
  return [
    { chunkId: 1, domainCode: "KRN", schemaVersion: 1, checksumScope: "compressed-payload", payload: stamp(1, mk(120)) },
    { chunkId: 2, domainCode: "KRN", schemaVersion: 2, checksumScope: "compressed-payload", payload: stamp(2, mk(80)) },
    { chunkId: 3, domainCode: "POP", schemaVersion: 1, checksumScope: "compressed-payload", payload: stamp(1, mk(60)) },
    { chunkId: 4, domainCode: "SAV", schemaVersion: 1, checksumScope: "compressed-payload", payload: stamp(1, new Uint8Array(0)) },
    { chunkId: 5, domainCode: "TER", schemaVersion: 1, derived: true, checksumScope: "compressed-payload", payload: stamp(1, mk(30)) },
  ];
}

const CORRUPTION_RESOLVER = (numericId) => {
  const table = {
    1: { domainCode: "KRN", checksumScope: "compressed-payload", derived: false },
    2: { domainCode: "KRN", checksumScope: "compressed-payload", derived: false },
    3: { domainCode: "POP", checksumScope: "compressed-payload", derived: false },
    4: { domainCode: "SAV", checksumScope: "compressed-payload", derived: false },
    5: { domainCode: "TER", checksumScope: "compressed-payload", derived: true },
  };
  return table[numericId];
};

function packCorruptionWorld() {
  return packSaveContainer(corruptionWorld(), {
    buildId: "farmandeh-p04-wave7",
    header: {
      scenarioId: 3,
      scenarioVersion: 1,
      seed: 0xfeed_face_cafe_baben,
      saveDay: 35,
      calendar: { year: 2026, month: 12, day: 27 },
      stateHash: 0x1234_5678_9abc_def0n,
      flags: 0,
    },
    codec: deflate6,
  });
}

// ── generation + self-verification ────────────────────────────────────────
const chain = museumChain();

// 1. the direct v4 reference: the same logical world built directly at v4
const directV4 = rehash(imageAt(CURRENT_VERSION));
const referenceHashHex = hashMigrationImageHex(directV4);

// 2. every historical fixture migrates to the reference hash
const fixtures = [];
for (const version of [1, 2, 3]) {
  const { file, stateHashHex } = packMuseumFixture(version);
  const loaded = readSaveContainer(file, {
    codec: deflate6,
    resolveChunk: MUSEUM_RESOLVER,
    supportedFormatVersion: CURRENT_VERSION,
    migrations: chain,
  });
  if (loaded.migration === undefined) fail(`v${version} fixture: the reader reported no migration`);
  const migratedHash = hashMigrationImageHex(loaded.migration.image);
  if (migratedHash !== referenceHashHex) {
    fail(`v${version} fixture migrated to ${migratedHash} but the reference is ${referenceHashHex}`);
  }
  if (loaded.migration.image.header.stateHash !== directV4.header.stateHash) {
    fail(`v${version} fixture's migrated stateHash does not match the reference image's`);
  }
  const steps = [];
  for (let slot = version; slot < CURRENT_VERSION; slot++) steps.push(slot);
  if (JSON.stringify([...loaded.migration.stepsRun]) !== JSON.stringify(steps)) {
    fail(`v${version} fixture ran slots ${loaded.migration.stepsRun} but expected ${steps}`);
  }
  fixtures.push({ file, name: `v${version}.sav`, formatVersion: version, stateHashHex, stepsToCurrent: steps });
}

// 3. the damaged goldens: damage, refuse, record the exact error code
const base = packCorruptionWorld();
const HEADER_SIZE = 128;
const ROW_SIZE = 48;
const CHUNK_COUNT = 5;

function readErrorCode(damaged) {
  try {
    readSaveContainer(damaged, { codec: deflate6, resolveChunk: CORRUPTION_RESOLVER });
  } catch (e) {
    return { code: e.code, message: e.message };
  }
  return undefined;
}

const damaged = [];

// (a) truncation: cut inside the payload area
const cutAt = HEADER_SIZE + CHUNK_COUNT * ROW_SIZE + 24;
const truncated = base.subarray(0, cutAt);
const truncatedError = readErrorCode(truncated);
if (truncatedError === undefined || truncatedError.code !== "ERR_TRUNCATED") {
  fail(`the truncated golden refused with ${truncatedError === undefined ? "NO ERROR" : truncatedError.code}, expected ERR_TRUNCATED`);
}
damaged.push({
  file: "corrupted-truncated.sav",
  expectedError: "ERR_TRUNCATED",
  note: `cut at byte ${cutAt} — inside the payload area (framing requires the last payload to end exactly at end-of-file)`,
});

// (b) bit flip: one byte inside the FIRST chunk's payload span
//     (table order: KRN/1, KRN/2, POP/3, SAV/4, TER/5 — KRN/1 is first)
const flipAt = HEADER_SIZE + CHUNK_COUNT * ROW_SIZE + 3;
const flipped = base.slice();
flipped[flipAt] = flipped[flipAt] ^ 0x40;
const flippedError = readErrorCode(flipped);
const FLIP_ALLOWED = new Set(["ERR_CHUNK_CHECKSUM", "ERR_DECOMPRESS", "ERR_CHUNK_STAMP", "ERR_CHUNK_SIZE"]);
if (flippedError === undefined || !FLIP_ALLOWED.has(flippedError.code)) {
  fail(`the bit-flip golden refused with ${flippedError === undefined ? "NO ERROR" : flippedError.code}, expected one of ${[...FLIP_ALLOWED].join("/")}`);
}
damaged.push({
  file: "corrupted-bitflip.sav",
  expectedError: flippedError.code,
  note: `byte ${flipAt} XOR 0x40 — inside chunk KRN/1's compressed payload; the integrity net (checksum/decompress/stamp) refuses it`,
});

// (c) reordered chunk table: swap the KEY FIELDS (chunkId + domainCode)
//     of rows 0 and 3 — offsets, sizes and checksums stay in place, so
//     only the ascending-key invariant can catch the lie
const reordered = base.slice();
const rowA = HEADER_SIZE + 0 * ROW_SIZE;
const rowB = HEADER_SIZE + 3 * ROW_SIZE;
for (let k = 0; k < 6; k++) {
  const a = reordered[rowA + k];
  reordered[rowA + k] = reordered[rowB + k];
  reordered[rowB + k] = a;
}
const reorderedError = readErrorCode(reordered);
if (reorderedError === undefined || reorderedError.code !== "ERR_CHUNK_ORDER") {
  fail(`the reordered golden refused with ${reorderedError === undefined ? "NO ERROR" : reorderedError.code}, expected ERR_CHUNK_ORDER`);
}
damaged.push({
  file: "corrupted-reordered.sav",
  expectedError: "ERR_CHUNK_ORDER",
  note: "the key fields (chunkId + domainCode) of table rows 0 and 3 swapped — offsets stay contiguous, only the ascending (domainCode, chunkId) invariant catches the reorder",
});

// 4. write everything (unless present and not forced)
if (!force && existsSync(join(outDir, "manifest.json"))) {
  console.log(`save-museum: ${outDir} already exists (use --force to regenerate) — verifying against the existing manifest`);
  const existing = JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf8"));
  if (existing.referenceStateHash !== referenceHashHex) {
    fail("the existing manifest's reference hash does not match this generator — regenerate with --force");
  }
  console.log("save-museum: existing fixtures verified (reference hash unchanged)");
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
for (const fixture of fixtures) {
  writeFileSync(join(outDir, fixture.name), fixture.file);
}
writeFileSync(join(outDir, "corrupted-truncated.sav"), truncated);
writeFileSync(join(outDir, "corrupted-bitflip.sav"), flipped);
writeFileSync(join(outDir, "corrupted-reordered.sav"), reordered);
writeFileSync(
  join(outDir, "manifest.json"),
  `${JSON.stringify(
    {
      world: {
        seed: MUSEUM_SEED,
        valuesLength: VALUES_LENGTH,
        note: "64 float64 values + a derived rank table — the SAME logical world serialized at each format version",
      },
      chain: {
        versions: [1, 2, 3, 4],
        slots: [1, 2, 3],
        note: "simulated 4-version history: v2 adds the u32 count; v3 adds the derived POP rank chunk; v4 grows checksum trailers",
      },
      referenceStateHash: referenceHashHex,
      fixtures: fixtures.map(({ name, formatVersion, stateHashHex, stepsToCurrent }) => ({
        file: name,
        formatVersion,
        stateHashHex,
        stepsToCurrent,
      })),
      damaged,
    },
    null,
    2,
  )}\n`,
);

console.log(`save-museum: wrote ${fixtures.length} migration fixtures + ${damaged.length} damaged goldens to ${outDir}`);
console.log(`save-museum: reference state hash (direct v4 image) = ${referenceHashHex}`);
console.log("save-museum: every fixture migrated to the reference hash; every damaged file refused (self-verified)");
