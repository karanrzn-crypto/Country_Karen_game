/**
 * @tst-id TC-0054
 * @tst-layer integration
 * @tst-class C-PROPERTY
 * @tst-evidence PT,GR
 * @tst-requirement WBS-004019
 * @tst-wbs WBS-004019, WBS-004014, WBS-004018
 * @tst-owner SAV
 * @tst-status active
 *
 * Cross-cutting corruption detection through the container (WBS-004019
 * acceptance): three damage classes, 100 seeded property cases each
 * (300 total), ZERO undetected corruptions:
 *   1. TRUNCATION — cutting the file at any byte in [1, len-1] is
 *      refused (framing requires the last payload to end exactly at
 *      end-of-file; a truncated save never partially opens);
 *   2. BIT FLIPS — 1 to 3 flipped bits anywhere in header, table or
 *      payloads; every case is refused, and when ALL flips land inside
 *      ONE chunk's payload span the named error carries that chunk's
 *      id (first failing chunk, WBS-004018 attribution);
 *   3. REORDERED CHUNK TABLE — swapping any two distinct 48-byte table
 *      rows is refused (the table is ascending by (domainCode, chunkId)
 *      — ERR_CHUNK_ORDER; a reordered table is corruption, never a
 *      "different but valid" file);
 *  plus the structured cut-point acceptance (5 cut points, 5/5 refused)
 *  and the golden damaged fixtures of the save museum (three stored
 *  damaged files, each refused with its manifest-recorded error code).
 *
 * Repair behaviour is P27's business — this suite only proves DETECTION.
 */
import * as fc from "fast-check";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { packSaveContainer, readSaveContainer } from "../../src/save/container.ts";
import type { SaveChunkInput, SaveChunkResolver } from "../../src/save/container.ts";
import { COMPRESSION_DEFLATE } from "../../src/save/compression.ts";
import type { SaveCodec } from "../../src/save/compression.ts";
import { SAVE_HEADER_SIZE } from "../../src/save/header.ts";
import { CHUNK_ROW_SIZE } from "../../src/save/chunkTable.ts";
import { serializeSoaChunk } from "../../src/save/soa.ts";
import { SYSTEM_CODES } from "../../src/kernel/schema.ts";
import { CorruptInputError } from "../../src/kernel/errors/taxonomy.ts";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";

const SEED = deriveSeed(20261226, "TC-0054-save-corruption");
const CHUNK_COUNT = 5;

/** The spike-recorded deflate-6 codec (host injection). */
const deflate6: SaveCodec = {
  method: COMPRESSION_DEFLATE,
  compress: (raw) => deflateSync(raw, { level: 6 }),
  decompress: (stored) => inflateSync(stored),
};

/** Stamp a u32 LE schemaVersion onto a payload (the chunk contract). */
function stamped(schemaVersion: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + body.length);
  new DataView(out.buffer).setUint32(0, schemaVersion, true);
  out.set(body, 4);
  return out;
}

/** A small world: 5 chunks across 3 domains, one derived (mirrors TC-0052). */
function buildChunks(rnd: ReturnType<typeof createSeededPrng>): SaveChunkInput[] {
  const mk = (n: number): Uint8Array => {
    const values = new Float64Array(n);
    for (let j = 0; j < n; j++) values[j] = Math.floor(rnd.next() * 100_000) / 100;
    return new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  };
  const soaPayload = serializeSoaChunk({
    columns: [
      { name: "population", kind: "float64" },
      { name: "unrest", kind: "float64" },
    ],
    ids: [1, 2, 3, 4],
    values: [Float64Array.from([1200.5, 3400, Number.NaN, 90.25]), Float64Array.from([0.1, -0, 0.3, 0.4])],
  });
  return [
    { chunkId: 3, domainCode: "POP", schemaVersion: 1, checksumScope: "compressed-payload" as const, payload: soaPayload },
    { chunkId: 1, domainCode: "KRN", schemaVersion: 1, checksumScope: "compressed-payload" as const, payload: stamped(1, mk(120)) },
    { chunkId: 2, domainCode: "KRN", schemaVersion: 2, checksumScope: "compressed-payload" as const, payload: stamped(2, mk(80)) },
    { chunkId: 5, domainCode: "TER", schemaVersion: 1, derived: true, checksumScope: "compressed-payload" as const, payload: stamped(1, mk(30)) },
    { chunkId: 4, domainCode: "SAV", schemaVersion: 1, checksumScope: "compressed-payload" as const, payload: stamped(1, new Uint8Array(0)) },
  ];
}

/** The registry-shaped resolver of the load path (chunk id -> domain). */
const RESOLVER: SaveChunkResolver = (numericId) => {
  const table: Record<number, { domainCode: string; checksumScope: "uncompressed-payload" | "compressed-payload"; derived?: boolean }> = {
    1: { domainCode: "KRN", checksumScope: "compressed-payload", derived: false },
    2: { domainCode: "KRN", checksumScope: "compressed-payload", derived: false },
    3: { domainCode: "POP", checksumScope: "compressed-payload", derived: false },
    4: { domainCode: "SAV", checksumScope: "compressed-payload", derived: false },
    5: { domainCode: "TER", checksumScope: "compressed-payload", derived: true },
  };
  return table[numericId];
};

function packOptions() {
  return {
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
  };
}

/** The packed base file plus each chunk's payload span (for attribution). */
function packedWorld(): { file: Uint8Array; spans: { chunkId: number; start: number; end: number }[] } {
  const rnd = createSeededPrng(SEED);
  const chunks = buildChunks(rnd);
  const file = packSaveContainer(chunks, packOptions());
  // reconstruct the stored-span map (same codec decision as the packer)
  const sorted = [...chunks].sort(
    (a, b) =>
      ((SYSTEM_CODES as readonly string[]).indexOf(a.domainCode) - (SYSTEM_CODES as readonly string[]).indexOf(b.domainCode)) || (a.chunkId - b.chunkId),
  );
  const spans: { chunkId: number; start: number; end: number }[] = [];
  let cursor = SAVE_HEADER_SIZE + CHUNK_COUNT * CHUNK_ROW_SIZE;
  for (const chunk of sorted) {
    const deflated = deflateSync(chunk.payload, { level: 6 });
    const stored = deflated.length < chunk.payload.length ? deflated : chunk.payload;
    spans.push({ chunkId: chunk.chunkId, start: cursor, end: cursor + stored.length });
    cursor += stored.length;
  }
  return { file, spans };
}

/** Read a damaged file; return the named error code, or "UNDETECTED"/"UNNAMED". */
function readDamaged(damaged: Uint8Array): string {
  try {
    readSaveContainer(damaged, { codec: deflate6, resolveChunk: RESOLVER });
  } catch (e) {
    const err = e as CorruptInputError;
    if (err.code === undefined || !err.code.startsWith("ERR_")) {
      return `UNNAMED:${String(e)}`;
    }
    return err.code;
  }
  return "UNDETECTED";
}

/** True when the refusal was a NAMED integrity error (never a raw throw). */
function refusedWithNamedError(damaged: Uint8Array): boolean {
  const code = readDamaged(damaged);
  return code !== "UNDETECTED" && !code.startsWith("UNNAMED:");
}

describe("TC-0054 corruption detection — 3 damage classes x 100 cases (WBS-004019)", () => {
  it("class 1 — PT-100: truncation at any byte is refused with a NAMED error (100/100, 0 undetected)", async () => {
    const { file } = packedWorld();
    const result = await runProperty(
      "corruption-truncation-100",
      fc.integer({ min: 1, max: file.length - 1 }),
      (cut: number): boolean =>
        // a raw (unnamed) throw would be a reader bug, not a detection
        refusedWithNamedError(file.subarray(0, cut)),
      { cases: 100, seed: 20261229 },
    );
    expect(result.passed).toBe(true);
    if (!result.passed) throw new Error(result.shrinkReport);
  });

  it("class 2 — PT-100: bit flips are refused and payload flips name their chunk", async () => {
    const { file, spans } = packedWorld();
    const result = await runProperty(
      "corruption-bitflips-100",
      fc.array(
        fc.record({
          pos: fc.integer({ min: 0, max: file.length - 1 }),
          bit: fc.integer({ min: 0, max: 7 }),
        }),
        { minLength: 1, maxLength: 3 },
      ),
      (flips: { pos: number; bit: number }[]): boolean => {
        const damaged = file.slice();
        for (const flip of flips) {
          damaged[flip.pos] = (damaged[flip.pos] as number) ^ (1 << flip.bit);
        }
        let error: CorruptInputError | undefined;
        let unnamed = false;
        try {
          readSaveContainer(damaged, { codec: deflate6, resolveChunk: RESOLVER });
        } catch (e) {
          const err = e as CorruptInputError;
          if (err.code === undefined || !err.code.startsWith("ERR_")) {
            unnamed = true; // a raw throw is a reader bug, not a detection
          } else {
            error = err;
          }
        }
        if (unnamed) return false;
        if (error === undefined) return false; // an undetected flip is a hole
        // when EVERY flip lands inside ONE chunk's payload span (nothing
        // in header or table — a damaged magic byte masks payload damage
        // with ERR_BAD_MAGIC and carries no chunk id), the named error
        // must carry that chunk's id (first failing chunk)
        const hitChunks = new Set<number>();
        let outsidePayload = false;
        for (const flip of flips) {
          const span = spans.find((s) => flip.pos >= s.start && flip.pos < s.end);
          if (span === undefined) outsidePayload = true;
          else hitChunks.add(span.chunkId);
        }
        if (!outsidePayload && hitChunks.size === 1) {
          const chunkId = hitChunks.values().next().value as number;
          if (!error.message.includes(`chunk ${chunkId}`)) return false;
        }
        return true;
      },
      { cases: 100, seed: 20261230 },
    );
    expect(result.passed).toBe(true);
    if (!result.passed) throw new Error(result.shrinkReport);
  });

  it("class 3 — PT-100: a reordered chunk table is refused (100/100, both reorder variants)", async () => {
    const { file } = packedWorld();
    const result = await runProperty(
      "corruption-reordered-table-100",
      fc
        .record({
          i: fc.integer({ min: 0, max: CHUNK_COUNT - 1 }),
          j: fc.integer({ min: 0, max: CHUNK_COUNT - 1 }),
          variant: fc.constantFrom("keys", "rows"),
        })
        .filter(({ i, j }) => i !== j),
      ({ i, j, variant }: { i: number; j: number; variant: "keys" | "rows" }): boolean => {
        const damaged = file.slice();
        const rowA = SAVE_HEADER_SIZE + i * CHUNK_ROW_SIZE;
        const rowB = SAVE_HEADER_SIZE + j * CHUNK_ROW_SIZE;
        // "keys" swaps ONLY the chunkId+domainCode fields (bytes 0..6) —
        // offsets stay contiguous, so the ascending-key invariant
        // (ERR_CHUNK_ORDER) is the detector; "rows" swaps the whole
        // 48-byte rows — the offset discontinuity (ERR_CHUNK_OVERLAP)
        // fires first. A swapped table can never re-sort into a valid file.
        const width = variant === "keys" ? 6 : CHUNK_ROW_SIZE;
        for (let k = 0; k < width; k++) {
          const a = damaged[rowA + k] as number;
          damaged[rowA + k] = damaged[rowB + k] as number;
          damaged[rowB + k] = a;
        }
        const expected = variant === "keys" ? "ERR_CHUNK_ORDER" : "ERR_CHUNK_OVERLAP";
        return readDamaged(damaged) === expected;
      },
      { cases: 100, seed: 20261231 },
    );
    expect(result.passed).toBe(true);
    if (!result.passed) throw new Error(result.shrinkReport);
  });

  it("structured cut points: 5 cuts, 5/5 refused", () => {
    const { file } = packedWorld();
    const cuts = [
      8, // mid magic — not even a header
      64, // inside the header fields
      SAVE_HEADER_SIZE, // header only, the table is gone
      SAVE_HEADER_SIZE + 2 * CHUNK_ROW_SIZE, // mid chunk table
      SAVE_HEADER_SIZE + CHUNK_COUNT * CHUNK_ROW_SIZE + 16, // mid payload area
    ];
    expect(cuts.length).toBe(5);
    for (const cut of cuts) {
      expect(cut).toBeGreaterThan(0);
      expect(cut).toBeLessThan(file.length);
      const code = readDamaged(file.subarray(0, cut));
      expect(code).not.toBe("UNDETECTED");
      expect(code.startsWith("ERR_")).toBe(true);
    }
  });

  it("golden damaged fixtures of the save museum: each refused with its recorded error", () => {
    const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "save-museum");
    const manifest = JSON.parse(
      readFileSync(join(fixturesDir, "manifest.json"), "utf8"),
    ) as { damaged: { file: string; expectedError: string; note: string }[] };
    expect(manifest.damaged.length).toBe(3);
    for (const entry of manifest.damaged) {
      const bytes = new Uint8Array(readFileSync(join(fixturesDir, entry.file)));
      const code = readDamaged(bytes);
      expect(code).toBe(entry.expectedError);
    }
  });
});
