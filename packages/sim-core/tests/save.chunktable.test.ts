/**
 * @tst-id TC-0049
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-004014
 * @tst-wbs WBS-004014
 * @tst-owner SAV
 * @tst-status active
 *
 * SAV chunk table and per-chunk framing with the checksum slot
 * (WBS-004014 acceptance):
 *  - a table of 200 SYNTHETIC chunks round-trips with identical ids,
 *    domain codes, schema versions, flags, offsets, sizes and checksum
 *    slots (the rows are ascending by (domainCode, chunkId) as written);
 *  - OVERLAPPING offsets are rejected in 10 of 10 crafted cases
 *    (ERR_CHUNK_OVERLAP — the payload area is contiguous by contract);
 *  - out-of-bounds offsets, reordered tables, non-zero reserved row bytes
 *    and reserved flag bits refuse with named errors;
 *  - every row is exactly 48 bytes (the frozen layout).
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";
import {
  CHUNK_FLAG_DERIVED,
  CHUNK_FLAG_STORED,
  CHUNK_ROW_SIZE,
  readChunkTable,
  writeChunkRows,
} from "../src/save/chunkTable.ts";
import type { ChunkRow } from "../src/save/chunkTable.ts";
import { SAVE_HEADER_SIZE } from "../src/save/header.ts";

const SEED = deriveSeed(20261226, "TC-0049-save-chunktable");

/** Build a synthetic chunk-set: contiguous payloads, ascending order. */
function syntheticRows(
  rnd: ReturnType<typeof createSeededPrng>,
  count: number,
): { rows: ChunkRow[]; fileSize: number } {
  const rows: ChunkRow[] = [];
  let cursor = SAVE_HEADER_SIZE + count * CHUNK_ROW_SIZE;
  let domain = 0;
  let chunkId = 1;
  for (let i = 0; i < count; i++) {
    const uncompressed = 8 + rnd.int(200);
    const stored = rnd.next() < 0.3;
    const size = stored ? uncompressed : Math.max(1, uncompressed - rnd.int(6));
    const flags = (rnd.next() < 0.2 ? CHUNK_FLAG_DERIVED : 0) | (stored ? CHUNK_FLAG_STORED : 0);
    rows.push({
      chunkId,
      domainCode: domain,
      schemaVersion: 1 + rnd.int(3),
      flags,
      dataOffset: cursor,
      compressedSize: size,
      uncompressedSize: uncompressed,
      payloadChecksum: rnd.int(0xffffffff),
    });
    cursor += size;
    // keep ascending (domainCode, chunkId): same domain for a few, then next
    if (rnd.next() < 0.25) {
      domain += 1;
      chunkId = 1;
    } else {
      chunkId += 1;
    }
  }
  return { rows, fileSize: cursor };
}

describe("TC-0049 SAV chunk table (WBS-004014)", () => {
  it("round trips 200 synthetic chunks with identical ids, offsets and lengths", () => {
    const rnd = createSeededPrng(SEED);
    const { rows, fileSize } = syntheticRows(rnd, 200);
    const table = writeChunkRows(rows);
    expect(table.length).toBe(200 * CHUNK_ROW_SIZE); // 48 bytes per row, frozen

    // a fake file: header (128) + table + payloads — the reader only needs
    // the byte range and the file size for framing validation
    const file = new Uint8Array(fileSize);
    file.set(table, SAVE_HEADER_SIZE);
    const parsed = readChunkTable(file, {
      tableOffset: SAVE_HEADER_SIZE,
      chunkCount: rows.length,
      fileSize,
    });
    expect(parsed.length).toBe(200);
    for (let i = 0; i < rows.length; i++) {
      const want = rows[i] as ChunkRow;
      const got = parsed[i] as ChunkRow;
      expect(got.chunkId).toBe(want.chunkId);
      expect(got.domainCode).toBe(want.domainCode);
      expect(got.schemaVersion).toBe(want.schemaVersion);
      expect(got.flags).toBe(want.flags);
      expect(got.dataOffset).toBe(want.dataOffset);
      expect(got.compressedSize).toBe(want.compressedSize);
      expect(got.uncompressedSize).toBe(want.uncompressedSize);
      expect(got.payloadChecksum).toBe(want.payloadChecksum);
    }
  });

  it("rejects overlapping offsets in 10 of 10 crafted cases (ERR_CHUNK_OVERLAP)", () => {
    const rnd = createSeededPrng(SEED);
    for (let attempt = 0; attempt < 10; attempt++) {
      const { rows, fileSize } = syntheticRows(rnd, 4);
      // craft the overlap: shift chunk 2's offset so it overlaps chunk 1's
      // payload area (contiguity is the contract — any deviation refuses)
      const first = rows[0] as ChunkRow;
      const second = rows[1] as ChunkRow;
      const overlapRow: ChunkRow = {
        ...second,
        dataOffset: first.dataOffset + 1, // inside chunk 1's payload
      };
      const crafted = [first, overlapRow, rows[2] as ChunkRow, rows[3] as ChunkRow];
      const file = new Uint8Array(fileSize);
      file.set(writeChunkRows(crafted), SAVE_HEADER_SIZE);
      expect(() =>
        readChunkTable(file, { tableOffset: SAVE_HEADER_SIZE, chunkCount: crafted.length, fileSize }),
      ).toThrowError(/ERR_CHUNK_OVERLAP/);
    }
  });

  it("rejects out-of-bounds payloads, reordered tables and damaged rows", () => {
    const rnd = createSeededPrng(SEED);
    const { rows } = syntheticRows(rnd, 3);
    const tableEnd = SAVE_HEADER_SIZE + rows.length * CHUNK_ROW_SIZE;
    const totalSize = (rows[rows.length - 1] as ChunkRow).dataOffset + (rows[rows.length - 1] as ChunkRow).compressedSize;

    // out-of-bounds payload: declare a size that runs past the file
    const oob = [...rows];
    oob[2] = { ...(oob[2] as ChunkRow), compressedSize: (oob[2] as ChunkRow).compressedSize + 1000 };
    const fileOob = new Uint8Array(totalSize);
    fileOob.set(writeChunkRows(oob), SAVE_HEADER_SIZE);
    expect(() =>
      readChunkTable(fileOob, { tableOffset: SAVE_HEADER_SIZE, chunkCount: 3, fileSize: totalSize }),
    ).toThrowError(/ERR_TRUNCATED/);

    // reordered table: a DETERMINISTIC 3-row set (same domain, ascending ids)
    const tableEnd2 = SAVE_HEADER_SIZE + 3 * CHUNK_ROW_SIZE;
    const orderedRows: ChunkRow[] = [
      { chunkId: 1, domainCode: 0, schemaVersion: 1, flags: 0, dataOffset: tableEnd2, compressedSize: 10, uncompressedSize: 10, payloadChecksum: 1 },
      { chunkId: 2, domainCode: 0, schemaVersion: 1, flags: 0, dataOffset: tableEnd2 + 10, compressedSize: 12, uncompressedSize: 12, payloadChecksum: 2 },
      { chunkId: 1, domainCode: 1, schemaVersion: 1, flags: 0, dataOffset: tableEnd2 + 22, compressedSize: 8, uncompressedSize: 8, payloadChecksum: 3 },
    ];
    const total2 = tableEnd2 + 30;
    // writer side: handing the rows out of order refuses
    const swapped = [orderedRows[1] as ChunkRow, orderedRows[0] as ChunkRow, orderedRows[2] as ChunkRow];
    expect(() => writeChunkRows(swapped)).toThrowError(/ERR_CHUNK_ORDER/);
    // reader side: swap ONLY the chunkId fields of rows 0 and 1 at the byte
    // level — offsets/sizes stay contiguous so the ORDER rule is what fires
    const fileSwapped = new Uint8Array(total2);
    const originalTable = writeChunkRows(orderedRows);
    const idA = new DataView(originalTable.buffer).getUint32(0, true);
    const idB = new DataView(originalTable.buffer).getUint32(CHUNK_ROW_SIZE, true);
    const swappedTable = originalTable.slice();
    const swappedView = new DataView(swappedTable.buffer);
    swappedView.setUint32(0, idB, true);
    swappedView.setUint32(CHUNK_ROW_SIZE, idA, true);
    fileSwapped.set(swappedTable, SAVE_HEADER_SIZE);
    expect(idA).toBe(1);
    expect(idB).toBe(2); // the swap inverts (2, 1) — a genuine order violation
    expect(() =>
      readChunkTable(fileSwapped, { tableOffset: SAVE_HEADER_SIZE, chunkCount: 3, fileSize: total2 }),
    ).toThrowError(/ERR_CHUNK_ORDER/);

    // non-zero reserved row byte (offset 42..47 inside the row)
    const fileReserved = new Uint8Array(totalSize);
    fileReserved.set(writeChunkRows(rows), SAVE_HEADER_SIZE);
    fileReserved[tableEnd - CHUNK_ROW_SIZE + 43] = 7;
    expect(() =>
      readChunkTable(fileReserved, { tableOffset: SAVE_HEADER_SIZE, chunkCount: 3, fileSize: totalSize }),
    ).toThrowError(/ERR_CHUNK_RESERVED/);

    // reserved flag bits (bit 2) inside a row
    const fileFlags = new Uint8Array(totalSize);
    const flagsTable = writeChunkRows(rows).slice();
    const view = new DataView(flagsTable.buffer);
    view.setUint32(10, 0x0000_0004 | view.getUint32(10, true), true); // row 0 flags |= bit 2
    fileFlags.set(flagsTable, SAVE_HEADER_SIZE);
    expect(() =>
      readChunkTable(fileFlags, { tableOffset: SAVE_HEADER_SIZE, chunkCount: 3, fileSize: totalSize }),
    ).toThrowError(/ERR_CHUNK_FIELD.*flags/);

    // trailing bytes after the last payload
    const fileTrailing = new Uint8Array(totalSize + 3);
    fileTrailing.set(writeChunkRows(rows), SAVE_HEADER_SIZE);
    expect(() =>
      readChunkTable(fileTrailing, { tableOffset: SAVE_HEADER_SIZE, chunkCount: 3, fileSize: totalSize + 3 }),
    ).toThrowError(/ERR_TRUNCATED/);
  });

  it("rejects a table that runs past the file (ERR_TRUNCATED)", () => {
    const file = new Uint8Array(SAVE_HEADER_SIZE + 2 * CHUNK_ROW_SIZE); // room for 2 rows only
    expect(() =>
      readChunkTable(file, { tableOffset: SAVE_HEADER_SIZE, chunkCount: 5, fileSize: file.length }),
    ).toThrowError(/ERR_TRUNCATED/);
  });

  it("round trips an empty table (chunkCount 0, header-only file)", () => {
    const file = new Uint8Array(SAVE_HEADER_SIZE);
    const parsed = readChunkTable(file, {
      tableOffset: SAVE_HEADER_SIZE,
      chunkCount: 0,
      fileSize: file.length,
    });
    expect(parsed).toEqual([]);
  });
});
