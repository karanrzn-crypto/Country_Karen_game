/**
 * @tst-id TC-0048
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-004013
 * @tst-wbs WBS-004013
 * @tst-owner SAV
 * @tst-status active
 *
 * SAV container header writer/reader with the forward-incompatibility
 * refusal (WBS-004013 acceptance):
 *  - round trip of 1000 RANDOM headers yields identical fields (the
 *    writer is byte-stable, the reader is exact);
 *  - the loader refuses a version ONE ABOVE supported in 100 of 100
 *    generated cases (ERR_FUTURE_VERSION — no guessing, no partial open);
 *  - the frozen layout: exactly 128 bytes, magic "FARMSAVE", checksum at
 *    offset 92 over bytes 0..91, reserved bytes zero;
 *  - damaged headers (bit flip, bad magic, non-zero reserved, reserved
 *    flag bits, unknown compression code, short file) refuse with named
 *    errors.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";
import {
  SAVE_FLAG_AUTOSAVE,
  SAVE_FLAG_QUICKSAVE,
  SAVE_FORMAT_VERSION,
  SAVE_HEADER_SIZE,
  SAVE_MAGIC,
  checkFormatVersion,
  readSaveHeader,
  writeSaveHeader,
} from "../src/save/header.ts";
import type { SaveHeaderFields } from "../src/save/header.ts";
import { checksum32 } from "../src/save/checksum.ts";

const SEED = deriveSeed(20261226, "TC-0048-save-header");

/** Build a random-but-valid header with the seeded PRNG. */
function randomFields(rnd: ReturnType<typeof createSeededPrng>): SaveHeaderFields {
  return {
    formatVersion: 1 + rnd.int(4),
    buildIdHash: BigInt(rnd.int(0x7fffffff)) << 32n | BigInt(rnd.int(0xffffffff)),
    scenarioId: 1 + rnd.int(3),
    scenarioVersion: rnd.int(0x10000),
    seed: BigInt(rnd.int(0xffffffff)) << 32n | BigInt(rnd.int(0xffffffff)),
    saveDay: rnd.int(400_000),
    calendar: { year: 1900 + rnd.int(200), month: 1 + rnd.int(12), day: 1 + rnd.int(28) },
    stateHash: BigInt(rnd.int(0xffffffff)) << 32n | BigInt(rnd.int(0xffffffff)),
    chunkCount: rnd.int(50),
    flags: rnd.pick([0, SAVE_FLAG_AUTOSAVE, SAVE_FLAG_QUICKSAVE, SAVE_FLAG_AUTOSAVE | SAVE_FLAG_QUICKSAVE]),
    compression: rnd.pick([0, 1, 2, 3]),
  };
}

describe("TC-0048 SAV container header (WBS-004013)", () => {
  it("round trips 1000 random headers with identical fields", () => {
    const rnd = createSeededPrng(SEED);
    for (let i = 0; i < 1000; i++) {
      const fields = randomFields(rnd);
      const bytes = writeSaveHeader(fields);
      expect(bytes.length).toBe(SAVE_HEADER_SIZE); // the frozen 128-byte layout
      const parsed = readSaveHeader(bytes, {
        supportedFormatVersion: fields.formatVersion, // read at its own version
      });
      expect(parsed.formatVersion).toBe(fields.formatVersion);
      expect(parsed.buildIdHash).toBe(fields.buildIdHash);
      expect(parsed.scenarioId).toBe(fields.scenarioId);
      expect(parsed.scenarioVersion).toBe(fields.scenarioVersion);
      expect(parsed.seed).toBe(fields.seed);
      expect(parsed.saveDay).toBe(fields.saveDay);
      expect(parsed.calendar).toEqual(fields.calendar);
      expect(parsed.stateHash).toBe(fields.stateHash);
      expect(parsed.chunkCount).toBe(fields.chunkCount);
      expect(parsed.flags).toBe(fields.flags);
      expect(parsed.compression).toBe(fields.compression);
    }
  });

  it("is byte-stable: the same fields always write the same 128 bytes", () => {
    const rnd = createSeededPrng(SEED);
    const fields = randomFields(rnd);
    const a = writeSaveHeader(fields);
    const b = writeSaveHeader(fields);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("refuses a version one above supported in 100 of 100 cases (ERR_FUTURE_VERSION)", () => {
    const rnd = createSeededPrng(SEED);
    for (let i = 0; i < 100; i++) {
      const supported = 1 + rnd.int(20);
      const fields = { ...randomFields(rnd), formatVersion: supported + 1 };
      const bytes = writeSaveHeader(fields);
      expect(() => readSaveHeader(bytes, { supportedFormatVersion: supported })).toThrowError(/ERR_FUTURE_VERSION/);
    }
  });

  it("classifies the three version states (older / equal / newer)", () => {
    expect(checkFormatVersion(1, 3)).toBe("older");
    expect(checkFormatVersion(3, 3)).toBe("equal");
    expect(checkFormatVersion(4, 3)).toBe("newer");
  });

  it("writes the magic and the checksum exactly where the layout freezes them", () => {
    const bytes = writeSaveHeader({ ...randomFields(createSeededPrng(SEED)), formatVersion: SAVE_FORMAT_VERSION });
    let magic = "";
    for (let i = 0; i < 8; i++) magic += String.fromCharCode(bytes[i] as number);
    expect(magic).toBe(SAVE_MAGIC);
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(92, true)).toBe(checksum32(bytes.subarray(0, 92)));
    for (let i = 63; i <= 91; i++) expect(bytes[i]).toBe(0);
    for (let i = 96; i <= 127; i++) expect(bytes[i]).toBe(0);
  });

  it("refuses damaged headers with named errors", () => {
    const fields = randomFields(createSeededPrng(SEED));
    const good = writeSaveHeader(fields);
    const view = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const recheck = (bytes: Uint8Array): Uint8Array => {
      view(bytes).setUint32(92, checksum32(bytes.subarray(0, 92)), true);
      return bytes;
    };

    // bit flip inside the checksummed region -> ERR_HEADER_CHECKSUM
    const flipped = good.slice();
    flipped[30] = (flipped[30] as number) ^ 0x40;
    expect(() => readSaveHeader(flipped)).toThrowError(/ERR_HEADER_CHECKSUM/);

    // bad magic -> ERR_BAD_MAGIC
    const badMagic = good.slice();
    badMagic[2] = 0x58; // "X"
    expect(() => readSaveHeader(badMagic)).toThrowError(/ERR_BAD_MAGIC/);

    // non-zero reserved byte (mutate, then re-checksum so the reserved rule fires)
    const reserved = good.slice();
    reserved[70] = 1;
    recheck(reserved);
    expect(() => readSaveHeader(reserved)).toThrowError(/ERR_HEADER_RESERVED/);

    // non-zero reservedTail byte
    const tail = good.slice();
    tail[120] = 2;
    recheck(tail);
    expect(() => readSaveHeader(tail)).toThrowError(/ERR_HEADER_RESERVED/);

    // re-checksummed header with a reserved flag bit set -> ERR_HEADER_FIELD
    const flagBits = recheck(good.slice());
    view(flagBits).setUint32(58, 0x0000_0100, true); // bit 8
    recheck(flagBits);
    expect(() => readSaveHeader(flagBits)).toThrowError(/ERR_HEADER_FIELD/);

    // re-checksummed header with an unknown compression code -> ERR_UNSUPPORTED_COMPRESSION
    const badCompression = recheck(good.slice());
    badCompression[62] = 9;
    recheck(badCompression);
    expect(() => readSaveHeader(badCompression)).toThrowError(/ERR_UNSUPPORTED_COMPRESSION/);

    // short file -> ERR_TRUNCATED
    expect(() => readSaveHeader(good.subarray(0, 64))).toThrowError(/ERR_TRUNCATED/);
  });

  it("refuses writer-side field violations (never writes a malformed header)", () => {
    const base = randomFields(createSeededPrng(SEED));
    const bad: SaveHeaderFields[] = [
      { ...base, scenarioId: 4 },
      { ...base, saveDay: -1 },
      { ...base, calendar: { ...base.calendar, month: 13 } },
      { ...base, flags: 0x100 },
      { ...base, compression: 7 },
      { ...base, formatVersion: 0 },
    ];
    for (const fields of bad) {
      expect(() => writeSaveHeader(fields)).toThrowError(/ERR_HEADER_FIELD/);
    }
  });
});
